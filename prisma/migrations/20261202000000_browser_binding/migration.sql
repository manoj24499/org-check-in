-- One registered browser per employee for the web portal (see lib/browserBinding.ts).
ALTER TABLE "User" ADD COLUMN "boundBrowserId" TEXT;
ALTER TABLE "User" ADD COLUMN "boundBrowserLabel" TEXT;
ALTER TABLE "User" ADD COLUMN "boundBrowserAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "pendingBrowserId" TEXT;
ALTER TABLE "User" ADD COLUMN "pendingBrowserLabel" TEXT;
ALTER TABLE "User" ADD COLUMN "pendingBrowserAt" TIMESTAMP(3);
