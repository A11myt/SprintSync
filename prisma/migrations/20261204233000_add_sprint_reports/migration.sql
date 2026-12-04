-- CreateTable
CREATE TABLE "SprintReport" (
    "sprintId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SprintReport_pkey" PRIMARY KEY ("sprintId")
);
