import type { ReactNode } from "react";

// El menú exclusivo de Superadmin vive en Navbar, sin duplicar la navegación.
export default function SuperadminLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
