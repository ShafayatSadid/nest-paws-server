const dns = require("node:dns");
dns.setServers(["8.8.8.8", "8.8.4.4"]);

const dotenv = require('dotenv')
dotenv.config()

// all imports
const express = require('express')
const cors = require('cors')
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');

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


async function run() {
    try {
        await client.connect();
        const db = client.db("nest-paws-server")
        const petsCollection = db.collection("pets")


        // get all pets
        app.get('/pets', async (req, res) => {
            const result = await petsCollection.find().toArray();
            res.send(result);
        })

        // get pet details
        app.get('/pets/:id', async (req, res) => {
            const { id } = req.params;
            const result = await petsCollection.findOne({_id: new ObjectId(id)})

            res.json(result)
        })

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