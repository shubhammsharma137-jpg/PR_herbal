export function toast(message: string) {
  const node = document.querySelector('#toast');
  if (!node) return;
  node.textContent = message;
  setTimeout(() => { if (node.textContent === message) node.textContent = ''; }, 3500);
}
