import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "WASL — تواصل بلا حدود",
  description: "WASL private messaging"
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ar" dir="rtl"><body>{children}</body></html>;
}
