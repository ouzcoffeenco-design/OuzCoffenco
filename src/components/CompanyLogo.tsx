interface CompanyLogoProps {
  alt?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CompanyLogoProps['size']>, string> = {
  sm: 'w-8 h-8',
  md: 'w-10 h-10',
  lg: 'w-14 h-14',
};

export function CompanyLogo({
  alt = 'OuzCoffee&Co. Logo',
  size = 'md',
  className = '',
}: CompanyLogoProps) {
  return (
    <div
      className={`${SIZE_CLASSES[size]} rounded-full bg-white border border-stone-200 overflow-hidden flex items-center justify-center shrink-0 ${className}`}
    >
      <img
        src="/assets/aistudio/Untitled_Design_508bbd4f.jpg"
        alt={alt}
        className="w-full h-full object-cover object-[50%_48.5%] scale-[1.45]"
      />
    </div>
  );
}
