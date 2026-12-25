const KEY = 'glebia-portfel';

export async function connectWallet() {
  if (window.ethereum) {
    const [address] = await window.ethereum.request({ method: 'eth_requestAccounts' });
    return { address, injected: true };
  }
  const { Wallet } = await import('ethers');
  let secret = localStorage.getItem(KEY);
  if (!secret) {
    secret = Wallet.createRandom().privateKey;
    localStorage.setItem(KEY, secret);
  }
  return { address: new Wallet(secret).address, injected: false };
}

export async function claimWithWallet(info, voucher, signature) {
  const { BrowserProvider, Contract } = await import('ethers');
  const chain = `0x${Number(info.chainId).toString(16)}`;
  await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chain }] });
  const signer = await new BrowserProvider(window.ethereum).getSigner();
  const mine = new Contract(info.mine, info.abi, signer);
  const tx = await mine.claim(voucher, signature);
  await tx.wait();
  return tx.hash;
}
