declare module '*.png' {
  const src: string;
  export default src;
}

declare module '*.css';

declare module '*?raw' {
  const raw: string;
  export default raw;
}
