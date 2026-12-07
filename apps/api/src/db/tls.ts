/**
 * Connection options for every Postgres pool (app, job queue, migrations).
 *
 * With DATABASE_CA_CERT (a PEM certificate) the server's certificate and host name are
 * verified against that CA: needed for databases signed by a private CA, such as
 * DigitalOcean Managed PostgreSQL. The driver lets ssl parameters in the URL override
 * `ssl`, so they are removed from the URL in that case. Without it, the URL is used as is.
 */
export function connectionOptions(
  url: string,
  caCert: string | undefined = process.env.DATABASE_CA_CERT,
): { connectionString: string; ssl?: { ca: string; rejectUnauthorized: true } } {
  if (caCert === undefined || caCert.trim() === '') return { connectionString: url };
  const parsed = new URL(url);
  for (const key of [...parsed.searchParams.keys()]) {
    if (key.startsWith('ssl') || key === 'uselibpqcompat') parsed.searchParams.delete(key);
  }
  return {
    connectionString: parsed.toString(),
    // Dashboards that keep secrets on one line may store the PEM with literal "\n".
    ssl: { ca: caCert.replaceAll('\\n', '\n'), rejectUnauthorized: true },
  };
}
