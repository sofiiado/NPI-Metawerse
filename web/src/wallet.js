import { BrowserProvider, Contract, JsonRpcProvider, Wallet, getAddress, hexlify, toUtf8Bytes } from 'ethers';

const SECRET = 'glebia-portfel';
const CHOICE = 'glebia-metamask';
const CHAINS = {
  11155111: { chainName: 'Sepolia', rpcUrls: ['https://ethereum-sepolia-rpc.publicnode.com'], nativeCurrency: { name: 'Sepolia ETH', symbol: 'ETH', decimals: 18 }, blockExplorerUrls: ['https://sepolia.etherscan.io'] },
  31337: { chainName: 'Głębia lokalna', rpcUrls: ['http://127.0.0.1:8545'], nativeCurrency: { name: 'Testowy ETH', symbol: 'ETH', decimals: 18 } }
};

const memory = {
  get: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      return;
    }
  }
};

function findProvider(wait = 400) {
  return new Promise((resolve) => {
    let fallback = null;
    const finish = (provider) => {
      window.removeEventListener('eip6963:announceProvider', listen);
      clearTimeout(timer);
      resolve(provider);
    };
    const listen = ({ detail }) => {
      if (detail.info.rdns.startsWith('io.metamask')) finish(detail.provider);
      else fallback ??= detail.provider;
    };
    const timer = setTimeout(() => finish(window.ethereum ?? fallback), wait);
    window.addEventListener('eip6963:announceProvider', listen);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
  });
}

const REFUSALS = {
  NotForSale: 'Ten okaz nie jest już na sprzedaż.',
  TermsChanged: 'Warunki zmieniły się w ostatniej chwili. Sprawdź je jeszcze raz.',
  AlreadyKept: 'Okaz z tego przebiegu już istnieje.',
  NotPaidOut: 'Najpierw odbierz tokeny za ten przebieg.',
  NotFinder: 'Okaz może odebrać tylko gracz, który go wykopał. Wybierz w MetaMasku tamto konto.',
  BadSignature: 'Weryfikator nie potwierdził tego przebiegu.',
  NotOwner: 'Ten okaz należy do kogoś innego.',
  Pledged: 'Okaz jest zastawiony.',
  NoLoan: 'Tej pożyczki już nie ma.',
  NotDue: 'Termin spłaty jeszcze nie minął.'
};

export function explain(error) {
  if (REFUSALS[error?.revert?.name]) return REFUSALS[error.revert.name];
  const code = error?.code ?? error?.info?.error?.code;
  if (code === 4001 || code === 'ACTION_REJECTED') return 'Prośba została odrzucona w portfelu.';
  if (code === -32002) return 'Prośba już czeka. Otwórz okno MetaMask.';
  if (code === 'INSUFFICIENT_FUNDS') return 'W portfelu brakuje testowego ETH na opłatę.';
  return error?.shortMessage ?? error?.message ?? 'Nieznany błąd portfela.';
}

export async function createWallet(info, onChange) {
  const provider = await findProvider();
  const state = { available: Boolean(provider), address: null, chainId: null };
  const expected = Number(info.chainId);
  const update = (changes) => {
    Object.assign(state, changes);
    onChange(state);
  };
  const first = (accounts) => (accounts[0] ? getAddress(accounts[0]) : null);
  const readChain = async () => Number(await provider.request({ method: 'eth_chainId' }));

  async function switchChain() {
    const chainId = `0x${expected.toString(16)}`;
    try {
      await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
    } catch (error) {
      const missing = error.code === 4902 || error.data?.originalError?.code === 4902;
      if (!missing || !CHAINS[expected]) throw error;
      await provider.request({ method: 'wallet_addEthereumChain', params: [{ chainId, ...CHAINS[expected] }] });
      if (await readChain() !== expected) await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
    }
    update({ chainId: await readChain() });
    if (state.chainId !== expected) throw new Error(`Wybierz w portfelu sieć ${CHAINS[expected]?.chainName ?? expected}.`);
  }

  const wallet = {
    state,
    get onChain() {
      return state.chainId === expected;
    },
    async connect() {
      const address = first(await provider.request({ method: 'eth_requestAccounts' }));
      memory.set(CHOICE, 'on');
      update({ address, chainId: await readChain() });
      if (!wallet.onChain) await switchChain();
    },
    async disconnect() {
      memory.set(CHOICE, 'off');
      update({ address: null });
      await provider.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] }).catch(() => {});
    },
    switchChain,
    async guest() {
      const secret = memory.get(SECRET) ?? Wallet.createRandom().privateKey;
      memory.set(SECRET, secret);
      return new Wallet(secret).address;
    },
    async claim(voucher, signature) {
      if (!state.address) await wallet.connect();
      if (await readChain() !== expected) await switchChain();
      const signer = await new BrowserProvider(provider).getSigner(state.address);
      const tx = await new Contract(info.mine, info.abi, signer).claim(voucher, signature);
      await tx.wait();
      return tx.hash;
    },
    async sign(text) {
      if (state.address) {
        return provider.request({ method: 'personal_sign', params: [hexlify(toUtf8Bytes(text)), state.address] });
      }
      await wallet.guest();
      return new Wallet(memory.get(SECRET)).signMessage(text);
    },
    async signer() {
      if (state.address) {
        if (await readChain() !== expected) await switchChain();
        return new BrowserProvider(provider).getSigner(state.address);
      }
      if (!info.rpc) throw new Error('Do zakupu w tej sieci potrzebny jest MetaMask.');
      await wallet.guest();
      return new Wallet(memory.get(SECRET), new JsonRpcProvider(info.rpc, undefined, { cacheTimeout: -1 }));
    },
    async pay(to, amount) {
      const tx = await new Contract(info.token, ['function transfer(address to, uint256 amount) returns (bool)'], await wallet.signer()).transfer(to, amount);
      const receipt = await tx.wait();
      return receipt.hash;
    },
    async trade(method, args, cost = 0n, note = () => {}) {
      const signer = await wallet.signer();
      const market = new Contract(info.market.address, info.market.abi, signer);
      if (cost > 0n) {
        const token = new Contract(info.token, ['function balanceOf(address) view returns (uint256)', 'function allowance(address, address) view returns (uint256)', 'function approve(address, uint256) returns (bool)'], signer);
        const own = await signer.getAddress();
        if (await token.balanceOf(own) < cost) throw new Error('Masz za mało OKR. Zdobądź więcej w kopalni.');
        if (await token.allowance(own, info.market.address) < cost) {
          note('approve');
          await (await token.approve(info.market.address, cost)).wait();
        }
      }
      await market[method].staticCall(...args);
      note('send');
      return (await (await market[method](...args)).wait()).hash;
    },
    async watchToken() {
      if (await readChain() !== expected) await switchChain();
      return provider.request({ method: 'wallet_watchAsset', params: { type: 'ERC20', options: { address: info.token, symbol: 'OKR', decimals: 18 } } });
    }
  };

  if (provider) {
    provider.on?.('accountsChanged', (accounts) => update({ address: memory.get(CHOICE) === 'off' ? null : first(accounts) }));
    provider.on?.('chainChanged', (chainId) => update({ chainId: Number(chainId) }));
    try {
      if (memory.get(CHOICE) !== 'off') state.address = first(await provider.request({ method: 'eth_accounts' }));
      state.chainId = await readChain();
    } catch {
      state.address = null;
    }
  }
  onChange(state);
  return wallet;
}
