// The static build substitutes a local worker for this HTTP transport.
export const request = (path, init) => fetch(path, init);
export const browserOnly = false;
