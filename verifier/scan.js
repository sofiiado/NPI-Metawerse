export async function scanLogs({ provider, filter, from, to, onLogs }) {
  let span = 10000;
  while (from <= to) {
    const end = Math.min(to, from + span - 1);
    try {
      await onLogs(await provider.getLogs({ ...filter, fromBlock: from, toBlock: end }), end);
      from = end + 1;
    } catch (error) {
      if (span <= 500) throw error;
      span = Math.floor(span / 4);
    }
  }
}
