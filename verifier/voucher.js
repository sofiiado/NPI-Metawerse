import { keccak256, TypedDataEncoder } from 'ethers';

export const TYPES = {
  Voucher: [
    { name: 'player', type: 'address' },
    { name: 'runId', type: 'bytes32' },
    { name: 'logHash', type: 'bytes32' },
    { name: 'seed', type: 'uint32' },
    { name: 'score', type: 'uint32' },
    { name: 'deadline', type: 'uint64' }
  ]
};

export const domainOf = (chainId, mine) => ({ name: 'Kopalnia', version: '1', chainId, verifyingContract: mine });

export const createVoucher = ({ player, runId, log, seed, score, now, validity = 86400 }) => ({
  player, runId, logHash: keccak256(log), seed, score, deadline: Math.floor(now / 1000) + validity
});

export const signVoucher = (signer, domain, voucher) => signer.signTypedData(domain, TYPES, voucher);

export const hashVoucher = (domain, voucher) => TypedDataEncoder.hash(domain, TYPES, voucher);
