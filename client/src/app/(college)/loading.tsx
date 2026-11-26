import { Skeleton, SkeletonLines } from '@/components/ui';

/** Route-level skeleton while a college screen loads. */
export default function Loading() {
  return (
    <>
      <div className="flex h-[52px] items-center border-b border-line px-6">
        <Skeleton w={160} />
      </div>
      <div className="flex flex-col gap-6 px-8 py-7">
        <Skeleton w={240} h={20} />
        <SkeletonLines rows={8} />
      </div>
    </>
  );
}
