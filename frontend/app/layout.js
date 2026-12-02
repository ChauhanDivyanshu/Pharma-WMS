import "./globals.css";

export const metadata = {
  title: "MMG Pharma WMS — Batch-Locked RFID Operations",
  description:
    "Centralized RFID Carton Tracking, Mask OCR Verification, and FEFO Batch Allocation for Care Formulation Labs / MMG Healthcare.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin=""
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Alata&family=Instrument+Sans:wght@400;500;600;700&family=Source+Code+Pro:wght@400;500;600;700&family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=block"
          rel="stylesheet"
        />
      </head>
      <body className="bg-light-surface text-light-on-surface min-h-screen">
        {children}
      </body>
    </html>
  );
}
