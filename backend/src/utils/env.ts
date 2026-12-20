export function getPort(): number {
  const fromEnv = process.env.PORT;
  const port = fromEnv ? Number(fromEnv) : 5000;
  if (!Number.isFinite(port) || port <= 0) return 5000;
  return port;
}
