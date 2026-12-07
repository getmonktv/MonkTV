// A bundled image (the grain): Vite gives its URL, Metro its asset id.
declare module '*.png' {
  const image: string | number;
  export default image;
}
