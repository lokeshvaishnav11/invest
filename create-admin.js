require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { User } = require("./models");

async function createAdmin() {
    try {
        await mongoose.connect(process.env.MONGO_URI);

        console.log("MongoDB connected successfully");

        const username = "admin";
        const password = "admin123";

        const hash = await bcrypt.hash(password, 12);

        await User.updateOne(
            { username },
            {
                $set: {
                    username,
                    hash,
                    role: "admin"
                }
            },
            {
                upsert: true
            }
        );

        console.log("Admin created or updated successfully");
        console.log("Username: admin");

    } catch (error) {
        console.error("Error:", error.message);
        process.exitCode = 1;

    } finally {
        await mongoose.disconnect();
    }
}

createAdmin();