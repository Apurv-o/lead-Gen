export function SkeletonBox({ className = "h-5 w-full" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-[#E6E0D0] ${className}`} />;
}

export function CardGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="surface-card p-5">
          <SkeletonBox className="h-3.5 w-28" />
          <SkeletonBox className="mt-4 h-8 w-20" />
          <SkeletonBox className="mt-3 h-3 w-36" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="surface-card overflow-hidden">
      <div className="border-b border-[#DDD7C8] px-5 py-4">
        <SkeletonBox className="h-4 w-48" />
      </div>
      <div className="divide-y divide-[#EAE4D6]">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 px-5 py-4">
            <SkeletonBox className="h-4 w-44" />
            <SkeletonBox className="h-4 w-24" />
            <SkeletonBox className="h-4 w-28" />
            <SkeletonBox className="ml-auto h-5 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
