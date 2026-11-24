import Image from "next/image";

export function BrandLogo() {
  return <Image src="/studio/logo.svg" alt="Miranda Innovación" width={106} height={77} className="brand-logo" unoptimized />;
}
