import "./globals.css";
export const metadata = {
  title: "Folio · Document chat",
  description: "Ask questions across your documents and verify each source.",
  icons: { icon: "/favicon.svg" },
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
