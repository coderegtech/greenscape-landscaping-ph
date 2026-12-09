-- CreateEnum
CREATE TYPE "PayrollStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'LOCKED');

-- CreateTable
CREATE TABLE "PayRate" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "dailyRateCentavos" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeductionRule" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "config" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeductionRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollRun" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "status" "PayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "computedAt" TIMESTAMP(3),
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "lockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payslip" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "employeeName" TEXT NOT NULL,
    "dailyRateCentavos" INTEGER NOT NULL,
    "workedMinutes" INTEGER NOT NULL,
    "paidLeaveDays" DECIMAL(5,2) NOT NULL,
    "basicCentavos" INTEGER NOT NULL,
    "leavePayCentavos" INTEGER NOT NULL,
    "grossCentavos" INTEGER NOT NULL,
    "sssCentavos" INTEGER NOT NULL,
    "philhealthCentavos" INTEGER NOT NULL,
    "pagibigCentavos" INTEGER NOT NULL,
    "taxCentavos" INTEGER NOT NULL,
    "netCentavos" INTEGER NOT NULL,

    CONSTRAINT "Payslip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayRate_employeeId_effectiveFrom_key" ON "PayRate"("employeeId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "DeductionRule_kind_effectiveFrom_key" ON "DeductionRule"("kind", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRun_number_key" ON "PayrollRun"("number");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRun_periodStart_key" ON "PayrollRun"("periodStart");

-- CreateIndex
CREATE INDEX "PayrollRun_status_idx" ON "PayrollRun"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Payslip_runId_employeeId_key" ON "Payslip"("runId", "employeeId");

-- AddForeignKey
ALTER TABLE "PayRate" ADD CONSTRAINT "PayRate_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayRate" ADD CONSTRAINT "PayRate_rate_check" CHECK ("dailyRateCentavos" >= 0);
ALTER TABLE "DeductionRule" ADD CONSTRAINT "DeductionRule_kind_check" CHECK ("kind" IN ('sss', 'philhealth', 'pagibig', 'tax'));
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_period_check" CHECK ("periodEnd" >= "periodStart");

-- Starting rules (employee shares), editable in the admin under Payroll > Deductions. Amounts in centavos.
-- Verify against the current SSS, PhilHealth, Pag-IBIG and BIR circulars before the first real run.
-- sss: 5% of the monthly salary credit (MSC), MSC ₱5,000–₱35,000 in ₱500 steps.
-- philhealth: 5% premium on monthly basic between ₱10,000 and ₱100,000, employee pays half.
-- pagibig: 1% up to ₱1,500 monthly compensation, else 2%, on at most ₱10,000.
-- tax: BIR semi-monthly withholding table (TRAIN, 2023 onward) on pay after the three contributions.
INSERT INTO "DeductionRule" ("id", "kind", "effectiveFrom", "config", "updatedAt") VALUES
  (gen_random_uuid(), 'sss', '2025-01-01', '{"rate":0.05,"mscMin":500000,"mscMax":3500000,"mscStep":50000}', NOW()),
  (gen_random_uuid(), 'philhealth', '2025-01-01', '{"rate":0.05,"employeeShare":0.5,"floor":1000000,"ceiling":10000000}', NOW()),
  (gen_random_uuid(), 'pagibig', '2025-01-01', '{"rate":0.02,"lowRate":0.01,"lowThreshold":150000,"cap":1000000}', NOW()),
  (gen_random_uuid(), 'tax', '2025-01-01', '{"brackets":[{"over":0,"base":0,"rate":0},{"over":1041700,"base":0,"rate":0.15},{"over":1666700,"base":93750,"rate":0.2},{"over":3333300,"base":427070,"rate":0.25},{"over":8333300,"base":1677070,"rate":0.3},{"over":33333300,"base":9177070,"rate":0.35}]}', NOW());
