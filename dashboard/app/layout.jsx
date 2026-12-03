import "./globals.css";

export const metadata = {
  title: "Agent Hill-Climb",
  description: "An agent that improves another agent, measured on τ-bench.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
