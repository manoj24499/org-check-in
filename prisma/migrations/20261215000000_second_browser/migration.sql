-- Second registered browser for the web portal (an employee may use two).
ALTER TABLE "User" ADD COLUMN "boundBrowser2Id" TEXT;
ALTER TABLE "User" ADD COLUMN "boundBrowser2Label" TEXT;
ALTER TABLE "User" ADD COLUMN "boundBrowser2At" TIMESTAMP(3);
