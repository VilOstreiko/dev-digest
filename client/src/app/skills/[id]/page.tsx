"use client";

import { useParams } from "next/navigation";
import { SkillDetailView } from "./_components/SkillDetailView";

export default function SkillDetailPage() {
  const { id } = useParams<{ id: string }>();
  return <SkillDetailView id={id} />;
}
