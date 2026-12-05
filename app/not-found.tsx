import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="py-16">
      <div className="exhibit">Not on file</div>
      <h1 className="serif text-3xl mt-2">That page is not in this binder</h1>
      <p className="text-2 mt-2">Go back to the inventory to continue.</p>
      <Link href="/" className="btn mt-4">Back to inventory</Link>
    </div>
  );
}
