import pkg from "pg";
import dotenv from "dotenv";
const { Pool } = pkg;
dotenv.config();

const connectionString = process.env.DATABASE_URL;
const host = process.env.DB_HOST;
const user = process.env.DB_USER;
const database = process.env.DB_DATABASE || process.env.DB_NAME;
const port = Number(process.env.DB_DBPORT || process.env.DB_PORT || 5432);
// Supabase poolers require TLS. Local PostgreSQL stays unencrypted unless
// explicitly enabled with DB_SSL=true.
const useSsl = process.env.DB_SSL === "true" || host?.endsWith(".supabase.com");

if (!connectionString && host?.endsWith(".pooler.supabase.com")) {
    if (user === host) {
        console.error(
            "Invalid database configuration: DB_USER contains the Supabase host. " +
            "Set DB_USER to the pooler user shown by Supabase (usually postgres.<project-ref>).",
        );
    } else if (!user?.startsWith("postgres.")) {
        console.error(
            "Invalid Supabase pooler user: DB_USER should usually be postgres.<project-ref>. " +
            "Copy the complete connection details from Supabase Dashboard > Connect.",
        );
    }
}

// Detect serverless environment (e.g. Vercel)
const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const maxConnections = Number(process.env.DB_POOL_MAX || (isServerless ? 1 : 5));

const pool = new Pool({
    ...(connectionString
        ? { connectionString }
        : {
            user,
            host,
            database,
            password: process.env.DB_PASSWORD,
            port,
        }),
    // Important for Vercel serverless functions:
    // 1 connection per warm function instance to avoid exceeding pooler limits.
    max: maxConnections,
    // Release idle connections after 10 seconds.
    idleTimeoutMillis: 10_000,
    // Wait up to 10 seconds for a free connection.
    connectionTimeoutMillis: 10_000,
    // Explicitly configure SSL here rather than in DATABASE_URL.
    ssl: connectionString || useSsl ? { rejectUnauthorized: false } : false,
    application_name: process.env.DB_APPLICATION_NAME || (isServerless ? "vercel-express-api" : "myyaan-backend"),
});

pool.on("error", (err) => {
    console.error("Unexpected PostgreSQL pool error:", err);
});

pool.on("connect", () => {
    console.log("Connection pool established with Database")
});

export default pool;
