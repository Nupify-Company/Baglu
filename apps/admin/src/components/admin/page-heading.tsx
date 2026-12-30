export function PageHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="mb-[18px] md:mb-[26px]">
      <h1 className="text-[clamp(1.85rem,4vw,2.65rem)] leading-[1.06] font-bold tracking-[-0.055em]">
        {title}
      </h1>
      <p className="mt-2 leading-normal text-admin-text-secondary">{description}</p>
    </div>
  );
}
