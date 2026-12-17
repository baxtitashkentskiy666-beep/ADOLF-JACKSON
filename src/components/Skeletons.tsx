import {ShimmerBlock} from './MotionPrimitives';

export function CategoryStripSkeleton({count = 7}: {count?: number}) {
  return (
    <div className="flex items-center gap-5 overflow-hidden py-1" aria-hidden="true">
      {Array.from({length: count}).map((_, idx) => (
        <div
          key={idx}
          className="relative overflow-hidden h-4 rounded bg-slate-100 dark:bg-slate-800 shrink-0"
          style={{width: `${68 + (idx % 3) * 22}px`}}
        >
          <div aria-hidden="true" className="shimmer-sweep absolute inset-0" />
        </div>
      ))}
    </div>
  );
}

export function CategoryCircleSkeleton({count = 6}: {count?: number}) {
  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-4 sm:gap-6" aria-hidden="true">
      {Array.from({length: count}).map((_, idx) => (
        <div key={idx} className="flex flex-col items-center gap-3">
          <ShimmerBlock className="w-20 h-20 sm:w-24 sm:h-24 md:w-28 md:h-28 rounded-full" />
          <ShimmerBlock className="h-3.5 w-20 rounded" />
        </div>
      ))}
    </div>
  );
}

export function ProductCardSkeleton({count = 8}: {count?: number}) {
  return (
    <div
      className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5"
      aria-label="Загрузка товаров"
    >
      {Array.from({length: count}).map((_, idx) => (
        <div
          key={idx}
          className="flex flex-col rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
        >
          <ShimmerBlock className="aspect-[4/3] w-full" />
          <div className="p-3 sm:p-4 flex flex-col flex-1 gap-2.5">
            <ShimmerBlock className="h-3 w-16 rounded" />
            <div className="space-y-1.5">
              <ShimmerBlock className="h-4 w-full rounded" />
              <ShimmerBlock className="h-4 w-3/4 rounded" />
            </div>
            <div className="mt-auto pt-2 flex flex-col gap-2.5">
              <ShimmerBlock className="h-5 w-28 rounded" />
              <ShimmerBlock className="h-9 w-full rounded-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function ProductDetailSkeleton() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12" aria-label="Загрузка карточки товара">
      <div className="lg:col-span-7 space-y-4">
        <ShimmerBlock className="aspect-[4/3] w-full rounded-2xl" />
        <div className="grid grid-cols-4 gap-3">
          {Array.from({length: 4}).map((_, idx) => (
            <ShimmerBlock key={idx} className="aspect-[4/3] rounded-xl" />
          ))}
        </div>
      </div>
      <div className="lg:col-span-5 space-y-5">
        <ShimmerBlock className="h-4 w-28 rounded" />
        <div className="space-y-2">
          <ShimmerBlock className="h-8 w-full rounded" />
          <ShimmerBlock className="h-8 w-2/3 rounded" />
        </div>
        <ShimmerBlock className="h-9 w-44 rounded" />
        <ShimmerBlock className="h-24 w-full rounded-2xl" />
        <ShimmerBlock className="h-12 w-full rounded-full" />
      </div>
    </div>
  );
}
