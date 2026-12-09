import { clientHeaders } from '@greenscape/auth/api';
import { getAccessToken } from '@greenscape/auth/next';
import { NextResponse, type NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f-]{36}$/i;

/** Streams one payslip PDF with the staff member's own token (payroll.read and the run's status are checked by the API). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; employeeId: string }> }) {
  const { id, employeeId } = await params;
  if (!UUID.test(id) || !UUID.test(employeeId)) return new NextResponse('Not found', { status: 404 });
  const token = await getAccessToken();
  if (!token) return NextResponse.redirect(new URL('/login', req.url));
  const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/v1/payroll/runs/${id}/payslips/${employeeId}.pdf`, { headers: { ...(await clientHeaders()), authorization: `Bearer ${token}` }, cache: 'no-store' });
  if (!res.ok) return new NextResponse('Payslip not available', { status: res.status });
  return new NextResponse(res.body, { headers: { 'content-type': 'application/pdf', 'content-disposition': res.headers.get('content-disposition') ?? 'attachment', 'cache-control': 'no-store' } });
}
