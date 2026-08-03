const dns = require("node:dns");
dns.setServers(["8.8.8.8", "8.8.4.4"]);

const dotenv = require('dotenv')
dotenv.config()

// all imports
const express = require('express')
const cors = require('cors')
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const { createRemoteJWKSet, jwtVerify } = require("jose-cjs");

const app = express()

// all .env
const port = process.env.PORT
const uri = process.env.MONGO_URI;

app.use(cors())
app.use(express.json())

// main server

// mongo client
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});

// JWKS

const JWKS = createRemoteJWKSet(
    new URL(`${process.env.CLIENT_URL}/api/auth/jwks`)
)

// verify token
const verifyToken = async (req, res, next) => {

    const header = req?.headers?.authorization;
    if (!header) {
        return res.status(401).json({ message: "Unauthorized" })
    }

    const token = header.split(" ")[1];
    if (!token) {
        return res.status(401).json({ message: "Unauthorized" })
    }

    try {
        const { payload } = await jwtVerify(token, JWKS);

        req.user = payload;
        return next();

    } catch (err) {
        console.log('error:', err);
        return res.status(403).json({ message: "Forbidden" })
    }


}

async function run() {
    try {
        await client.connect();
        const db = client.db("nest-paws-server")
        const petsCollection = db.collection("pets")
        const requestCollections = db.collection("requests")


        // get all pets
        // get all pets with search, filter, sort
        app.get('/pets', async (req, res) => {
            try {
                const { search, species, sort } = req.query;
                let query = {};

                //  Search by name (case-insensitive)
                if (search) {
                    query.name = { $regex: search, $options: 'i' };
                }

                //  Filter by species ($in)
                if (species) {
                    const speciesArray = species.split(',');
                    query.species = { $in: speciesArray };
                }

                // Sorting
                let sortOption = {};
                if (sort) {
                    const [field, order] = sort.split('_');
                    sortOption[field] = order === 'desc' ? -1 : 1;
                } else {
                    sortOption = { createdAt: -1 }; // default newest first
                }

                const result = await petsCollection.find(query).sort(sortOption).toArray();
                res.json(result);
            } catch (error) {
                res.status(500).json({ message: error.message });
            }
        });

        // get pet details
        app.get('/pets/:id', verifyToken, async (req, res) => {
            const { id } = req.params;
            const result = await petsCollection.findOne({ _id: new ObjectId(id) })

            res.json(result)
        })

        // add new pet
        app.post('/pets', verifyToken, async (req, res) => {
            const pet = req.body;
            pet.adopted = false;
            const result = await petsCollection.insertOne(pet)
            res.json(result);
        })

        // delete 
        app.delete("/pets/:petId", verifyToken, async (req, res) => {
            const { petId } = req.params;

            const result = await petsCollection.deleteOne({
                _id: new ObjectId(petId),
                ownerEmail: req.user.email,
            });

            res.json(result);
        });

        // update
        app.patch("/pets/:id", verifyToken, async (req, res) => {
            const { id } = req.params;

            const result = await petsCollection.updateOne(
                {
                    _id: new ObjectId(id),
                    ownerEmail: req.user.email,
                },
                {
                    $set: req.body,
                }
            );

            res.json(result);
        });

        // my listings ,get pets by user email
        app.get("/my-listings", verifyToken, async (req, res) => {
            const result = await petsCollection.find({ ownerEmail: req.user.email }).toArray();

            res.json(result);
        });


        // requests management

        // post new request

        app.post('/requests', verifyToken, async (req, res) => {
            try {
                // ✅ সব ডেটা ডিস্ট্রাকচার
                const { petId, pickupDate, message } = req.body;

                const pet = await petsCollection.findOne({ _id: new ObjectId(petId) });

                if (!pet) {
                    return res.status(404).json({ message: 'Pet not found' });
                }

                if (pet.ownerEmail === req.user.email) {
                    return res.status(400).json({ message: "You cannot request to adopt your own pet" });
                }

                if (pet.adopted) {
                    return res.status(400).json({ message: 'This pet is already adopted' });
                }

                const existing = await requestCollections.findOne({
                    petId: new ObjectId(petId),
                    userId: new ObjectId(req.user.id),
                    status: 'pending',
                });

                if (existing) {
                    return res.status(400).json({ message: 'You already have a pending request for this pet' });
                }

                // ✅ সব ভেরিয়েবল সঠিক
                const newRequest = {
                    petId: new ObjectId(petId),
                    userId: new ObjectId(req.user.id),
                    userEmail: req.user.email,      // ← ঠিক করা
                    userName: req.user.name,
                    pickupDate: new Date(pickupDate), // ← pickupDate পাওয়া যাচ্ছে
                    message: message || '',           // ← message পাওয়া যাচ্ছে
                    status: 'pending',
                    createdAt: new Date(),
                };

                const result = await requestCollections.insertOne(newRequest);

                res.json(result);

            } catch (error) {
                console.error('POST /requests error:', error);
                res.status(500).json({ message: error.message });
            }
        });

        // GET by user
        app.get('/requests/my-requests', verifyToken, async (req, res) => {
            try {

                const requests = await requestsCollection.find({ userId: new ObjectId(req.user.id) }).sort({ createdAt: -1 }).toArray();


                const requestsWithPet = await Promise.all(
                    requests.map(async (req) => {
                        const pet = await petsCollection.findOne({ _id: req.petId });
                        return { ...req, pet };
                    })
                );


                res.json(requestsWithPet);

            } catch (error) {
                console.error('Error fetching my requests:', error);
                res.status(500).json({ message: error.message });
            }
        });


        // GET by pet
        app.get('/requests/pet/:petId', verifyToken, async (req, res) => {
            try {

                const { petId } = req.params;


                const pet = await petsCollection.findOne({ _id: new ObjectId(petId) });
                if (!pet) {
                    return res.status(404).json({ message: 'Pet not found' });
                }


                if (pet.ownerEmail !== req.user.email) {
                    return res.status(403).json({ message: 'Not authorized to view these requests' });
                }


                const requests = await requestsCollection
                    .find({ petId: new ObjectId(petId) })
                    .sort({ createdAt: -1 })
                    .toArray();


                res.json(requests);

            } catch (error) {
                console.error('Error fetching pet requests:', error);
                res.status(500).json({ message: error.message });
            }
        });

        // PUT approve or reject
        app.put('/requests/:id/status', verifyToken, async (req, res) => {
            try {
                const { id } = req.params;
                const { status } = req.body;


                const request = await requestsCollection.findOne({ _id: new ObjectId(id) });
                if (!request) {
                    return res.status(404).json({ message: 'Request not found' });
                }


                const pet = await petsCollection.findOne({ _id: request.petId });
                if (!pet) {
                    return res.status(404).json({ message: 'Pet not found' });
                }


                if (pet.ownerEmail !== req.user.email) {
                    return res.status(403).json({ message: 'Not authorized' });
                }


                if (request.status !== 'pending') {
                    return res.status(400).json({ message: 'Request already processed' });
                }


                if (status === 'approved') {
                    if (pet.adopted) {
                        return res.status(400).json({ message: 'Pet is already adopted' });
                    }


                    await petsCollection.updateOne(
                        { _id: new ObjectId(pet._id) },
                        { $set: { adopted: true } }
                    );

                    await requestsCollection.updateMany(
                        {
                            petId: new ObjectId(pet._id),
                            status: 'pending',
                            _id: { $ne: new ObjectId(id) }
                        },
                        { $set: { status: 'rejected' } }
                    );
                }


                await requestsCollection.updateOne(
                    { _id: new ObjectId(id) },
                    { $set: { status } }
                );

                res.json({ message: `Request ${status} successfully` });

            } catch (error) {
                console.error('Error updating request status:', error);
                res.status(500).json({ message: error.message });
            }
        });


        // DELETE /
        app.delete('/requests/:id', verifyToken, async (req, res) => {
            try {
                const { id } = req.params;


                const request = await requestsCollection.findOne({ _id: new ObjectId(id) });
                if (!request) {
                    return res.status(404).json({ message: 'Request not found' });
                }


                if (request.userId.toString() !== req.user.id) {
                    return res.status(403).json({ message: 'Not authorized to cancel this request' });
                }


                if (request.status !== 'pending') {
                    return res.status(400).json({ message: 'Only pending requests can be cancelled' });
                }


                await requestsCollection.deleteOne({ _id: new ObjectId(id) });


                res.json({ message: 'Request cancelled successfully' });

            } catch (error) {
                console.error('Error cancelling request:', error);
                res.status(500).json({ message: error.message });
            }
        });


        await client.db("admin").command({ ping: 1 });
        console.log("Pinged your deployment. You successfully connected to MongoDB!");
    } finally {

        // await client.close();
    }
}




app.get('/', (req, res) => {
    res.send('nest-paws-server is running')
})

app.listen(port, () => {
    console.log(`Server running on ${port}`);
})

run().catch(console.dir);