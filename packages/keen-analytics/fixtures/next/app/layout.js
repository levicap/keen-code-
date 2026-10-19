import KeenClient from "./keen-client";
export default function RootLayout({children}) {
  return <html lang="en"><body><KeenClient site={process.env.KEEN_SITE_ID} host={process.env.KEEN_COLLECTOR_URL} />{children}</body></html>;
}
