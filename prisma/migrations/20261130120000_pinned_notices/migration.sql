-- CreateTable
CREATE TABLE "PinnedNotice" (
    "organizationId" TEXT NOT NULL,
    "noticeId" TEXT NOT NULL,
    "pinnedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PinnedNotice_pkey" PRIMARY KEY ("organizationId","noticeId")
);

-- CreateIndex
CREATE INDEX "PinnedNotice_organizationId_createdAt_idx" ON "PinnedNotice"("organizationId", "createdAt");

-- AddForeignKey
ALTER TABLE "PinnedNotice" ADD CONSTRAINT "PinnedNotice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PinnedNotice" ADD CONSTRAINT "PinnedNotice_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "Notice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PinnedNotice" ADD CONSTRAINT "PinnedNotice_pinnedById_fkey" FOREIGN KEY ("pinnedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
