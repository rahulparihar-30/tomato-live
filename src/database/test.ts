import prisma from "./prisma.js";

async function main() {
    try {
        await prisma.$connect();
        console.log("PostgreSQL connected successfully")
        const users = await prisma.user.findMany()
        console.log("Users;", users)
    } catch (error) {
        console.error("Database connection failed:", error);
        process.exitCode = 1;
    } finally {
        await prisma.$disconnect();
    }
}

main();