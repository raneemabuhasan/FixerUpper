import type { SVGProps } from 'react';

export function Flag(props: SVGProps<SVGSVGElement>) {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M4 15C10 12 14 18 20 15V4C14 7 10 1 4 4ZM4 15V21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

export function RouteIcon(props: SVGProps<SVGSVGElement>) {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M4 18C4 19.10457 4.89543 20 6 20C7.10457 20 8 19.10457 8 18C8 16.89543 7.10457 16 6 16C4.89543 16 4 16.89543 4 18ZM16 6H8C6.89543 6 6 6.89543 6 8V10C6 11.10457 6.89543 12 8 12H16C17.10457 12 18 12.89543 18 14V16C18 17.10457 17.10457 18 16 18H8M16 6C16 7.10457 16.89543 8 18 8C19.10457 8 20 7.10457 20 6C20 4.89543 19.10457 4 18 4C16.89543 4 16 4.89543 16 6Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

export function UserCheckCorner(props: SVGProps<SVGSVGElement>) {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" {...props}>
    <path d="M5 7C5 9.20914 6.79086 11 9 11C11.20914 11 13 9.20914 13 7C13 4.79086 11.20914 3 9 3C6.79086 3 5 4.79086 5 7ZM3 21C3 17.68629 5.68629 15 9 15M13 17L16 20L21 14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
