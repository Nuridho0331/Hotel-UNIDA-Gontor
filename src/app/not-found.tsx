
import Link from "next/link";

export default function NotFoundPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f4ef] px-6 py-32">
      <div className="max-w-xl text-center">
        <p className="text-sm font-semibold uppercase tracking-[0.25em] text-amber-800">
          Hotel UNIDA Gontor
        </p>

        <h1 className="mt-6 text-8xl font-semibold text-neutral-900">
          404
        </h1>

        <h2 className="mt-6 text-3xl font-semibold text-neutral-900">
          Halaman Tidak Ditemukan
        </h2>

        <p className="mt-4 leading-7 text-neutral-600">
          Maaf, halaman yang Anda cari tidak tersedia
          atau alamat yang dimasukkan kurang tepat.
        </p>

        <div className="mt-9 flex flex-wrap justify-center gap-3">
          <Link
            href="/"
            className="rounded-xl bg-amber-900 px-6 py-3 text-sm font-semibold text-white hover:bg-amber-950"
          >
            Kembali ke Beranda
          </Link>

          <Link
            href="/rooms"
            className="rounded-xl border border-neutral-300 bg-white px-6 py-3 text-sm font-semibold text-neutral-800 hover:bg-neutral-50"
          >
            Lihat Kamar
          </Link>
        </div>
      </div>
    </main>
  );
}
