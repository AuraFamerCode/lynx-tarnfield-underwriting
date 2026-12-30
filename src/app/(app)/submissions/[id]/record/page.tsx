import { RecordView } from "@/components/RecordView";

export default async function RecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RecordView submissionId={decodeURIComponent(id)} />;
}
