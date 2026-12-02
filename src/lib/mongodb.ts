import mongoose from 'mongoose';

/**
 * Prefer MongoDB Atlas (`mongodb+srv://...`) via `MONGODB_URI`.
 * Local fallback is only for offline/dev when Atlas is unset.
 */
function resolveMongoUri() {
  const uri = process.env.MONGODB_URI?.trim();
  if (uri) return uri;
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'MONGODB_URI is required in production (use a MongoDB Atlas connection string).'
    );
  }
  return 'mongodb://127.0.0.1:27017/fitai-coach';
}

type MongooseCache = {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
};

declare global {
  // eslint-disable-next-line no-var
  var mongooseCache: MongooseCache | undefined;
}

const cached: MongooseCache = global.mongooseCache || {
  conn: null,
  promise: null,
};

global.mongooseCache = cached;

export async function connectMongo() {
  if (cached.conn) return cached.conn;

  const uri = resolveMongoUri();
  if (!cached.promise) {
    cached.promise = mongoose
      .connect(uri, {
        bufferCommands: false,
        // Atlas-friendly timeouts (also fine for local Mongo).
        serverSelectionTimeoutMS: 15_000,
        connectTimeoutMS: 15_000,
      })
      .then((conn) => {
        if (process.env.NODE_ENV !== 'production') {
          const host = uri.includes('@')
            ? uri.replace(/:\/\/.*@/, '://***@').replace(/\?.*$/, '')
            : uri;
          console.log(`[mongo] connected → ${host}`);
        }
        return conn;
      })
      .catch((err) => {
        cached.promise = null;
        throw err;
      });
  }

  cached.conn = await cached.promise;
  return cached.conn;
}

export function isAtlasUri(uri = process.env.MONGODB_URI || '') {
  return /^mongodb\+srv:\/\//i.test(uri.trim());
}
