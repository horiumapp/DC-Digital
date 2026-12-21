/** Senha de primeiro acesso, gerada no navegador e exibida uma única vez. */
export function gerarSenhaTemporaria(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const symbols = '!@#$%&*';
  let pwd = '';
  const arr = new Uint8Array(9);
  crypto.getRandomValues(arr);
  for (let i = 0; i < 8; i++) {
    pwd += chars[arr[i] % chars.length];
  }
  const sym = symbols[arr[8] % symbols.length];
  return `${pwd}1aA${sym}`;
}
