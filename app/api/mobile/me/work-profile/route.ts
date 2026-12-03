import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireEmployee, SESSION_CHANGED_MESSAGE } from "@/lib/webEmployee";
import { limitEmployeeAction } from "@/lib/actionLimit";
import { cleanWorkField } from "@/lib/workProfile";

const bodySchema = z.object({ department: z.string(), jobTitle: z.string() });

/**
 * The employee's own department and job title, given once (My Page prompt and the phone app). They can't be changed
 * from here afterwards: a wrong value is corrected by an admin.
 */
export async function POST(req: NextRequest) {
  const auth = await requireEmployee(req);
  if (!auth) return NextResponse.json({ error: SESSION_CHANGED_MESSAGE }, { status: 401 });
  const limited = await limitEmployeeAction(auth.sub, "work-profile", 10);
  if (limited) return limited;

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  const department = parsed.success ? cleanWorkField(parsed.data.department) : null;
  const jobTitle = parsed.success ? cleanWorkField(parsed.data.jobTitle) : null;
  if (!department) return NextResponse.json({ error: "Enter your department (2 to 80 characters)." }, { status: 400 });
  if (!jobTitle) return NextResponse.json({ error: "Enter your role (2 to 80 characters)." }, { status: 400 });

  // Only fills while something is still empty, so two tabs can't overwrite each other.
  const res = await prisma.user.updateMany({
    where: { id: auth.sub, organizationId: auth.organizationId, OR: [{ department: null }, { jobTitle: null }] },
    data: { department, jobTitle },
  });
  if (res.count === 0) {
    return NextResponse.json({ error: "Your department and role are already saved. Ask your admin to change them." }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}
