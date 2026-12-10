import type { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="surface-card flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="rounded-xl border border-[#DDD7C8] bg-[#F4F0E5] p-3 text-[#092B2B]">
        <Icon size={22} />
      </div>
      <h3 className="mt-4 text-base font-semibold text-[#172424]">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-[#536360]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
