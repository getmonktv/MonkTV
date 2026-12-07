// A bundled image: Vite gives its URL, Metro its asset id.
declare module '*.webp' {
  const image: string | number;
  export default image;
}
declare module '*.png' {
  const image: string | number;
  export default image;
}
