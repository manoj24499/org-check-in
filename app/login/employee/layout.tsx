import type { Metadata } from "next";

export const metadata: Metadata = { title: "Employee sign in" };

export default function EmployeeLoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
