import { readFileSync } from 'node:fs';
import { Contract, ContractFactory } from 'ethers';

export const LIMITS = { run: 3000, player: 15000, global: 500000 };
const NETWORKS = { 11155111: 'Sepolia', 31337: 'lokalna' };

export function artifact(name) {
  return JSON.parse(readFileSync(new URL(`../artifacts/${name}.json`, import.meta.url), 'utf8'));
}

export async function deployMine(owner, verifier, limits = LIMITS) {
  const { abi, bytecode } = artifact('Kopalnia');
  const mine = await new ContractFactory(abi, bytecode, owner).deploy(verifier, limits.run, limits.player, limits.global);
  const receipt = await mine.deploymentTransaction().wait();
  const { chainId } = await owner.provider.getNetwork();
  const address = await mine.getAddress();
  const token = await new Contract(address, abi, owner).token();
  return { network: NETWORKS[chainId] ?? `sieć ${chainId}`, chainId: Number(chainId), mine: address, token, transaction: receipt.hash, block: receipt.blockNumber };
}

export async function deployMarket(owner, mine) {
  const { abi, bytecode } = artifact('Targ');
  const market = await new ContractFactory(abi, bytecode, owner).deploy(mine);
  const receipt = await market.deploymentTransaction().wait();
  return { market: await market.getAddress(), marketTransaction: receipt.hash, marketBlock: receipt.blockNumber };
}
