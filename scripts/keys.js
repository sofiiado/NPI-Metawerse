export function readKey(name, env = process.env) {
  const text = (env[name] ?? '').trim();
  if (!text) return null;
  const key = text.startsWith('0x') ? text : `0x${text}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error(`${name} w pliku .env nie wygląda na klucz prywatny (64 znaki szesnastkowe)`);
  return key;
}

export function requireKey(name, env) {
  const key = readKey(name, env);
  if (!key) throw new Error(`Uzupełnij ${name} w pliku .env`);
  return key;
}

export async function run(action) {
  try {
    await action();
  } catch (error) {
    console.error(error.shortMessage ?? error.message);
    process.exitCode = 1;
  }
}
