import { Workspace } from "@/components/workspace/Workspace";

export default async function SubmissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Workspace submissionId={decodeURIComponent(id)} />;
}
