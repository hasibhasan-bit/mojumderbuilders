import TrackForm from "./TrackForm";

export default async function Track({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { ref } = await searchParams;
  return (
    <>
      <h1>অর্ডারের অবস্থা</h1>
      <p className="muted">রেফারেন্স নম্বর ও যে মোবাইল নম্বর দিয়ে অর্ডার করেছেন, দুটোই দিন।</p>
      <TrackForm initialRef={ref ?? ""} />
    </>
  );
}
