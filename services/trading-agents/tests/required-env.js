/** A host, port or URL these scripts need. Nothing is built in: set it from docker/secrets/endpoints.env or .env.local. */
export function requiredEnv(name) {
  const value = process.env[name];
  if (!value || value.includes('<')) throw new Error(`${name} is not set (see tools/endpoints.env.example and .env.example).`);
  return value;
}
