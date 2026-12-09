import { api } from '@greenscape/auth/api';
import { PageHeader } from '@greenscape/ui/layout/dashboard';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ProjectForm } from '@/components/project-form';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'New project' };
export const dynamic = 'force-dynamic';

export default async function NewProjectPage() {
  const me = await getStaff();
  if (!me || !can(me, 'projects.manage')) redirect('/projects');
  const people = await api('/v1/projects/crew-options', z.array(z.object({ id: z.string(), name: z.string() })));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="New project" />
      <ProjectForm people={people} initial={{ id: null, name: '', clientName: '', siteAddress: '', status: 'PLANNED', startDate: '', endDate: '', budget: '', actual: '', notes: '', crew: [] }} />
    </div>
  );
}
