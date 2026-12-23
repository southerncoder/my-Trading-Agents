/** A setting that has no built-in default. Hosts, ports and URLs come from docker/secrets/endpoints.env through Compose. */
export function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.includes('<')) throw new Error(`${name} is not set. Add it to docker/secrets/endpoints.env (see tools/endpoints.env.example).`);
  return value;
}

export function requiredPort(name: string): number {
  const port = Number(requiredEnv(name));
  if (!Number.isInteger(port) || port <= 0) throw new Error(`${name} is not a port number.`);
  return port;
}
