import { CommerceProvider } from "@/commerce/CommerceProvider";
import { getCommerceSeed } from "@/commerce/seed.server";

export default async function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <CommerceProvider seed={await getCommerceSeed()} />
      {children}
    </>
  );
}
