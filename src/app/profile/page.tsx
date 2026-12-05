"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { FormEvent, useEffect, useState } from "react";

type ProfileUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  createdAt: string;
};

export default function ProfilePage() {
  const { update } = useSession();

  const [profile, setProfile] = useState<ProfileUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  // Form Informasi Akun
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [savingInfo, setSavingInfo] = useState(false);
  const [infoMsg, setInfoMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  // Form Ganti Password
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPass, setSavingPass] = useState(false);
  const [passMsg, setPassMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        setLoading(true);
        const res = await fetch("/api/profile", { cache: "no-store" });
        const data = await res.json();
        if (!active) return;

        if (!res.ok) {
          setLoadError(data.message || "Gagal memuat profil.");
          return;
        }

        const u = data.user as ProfileUser;
        setProfile(u);
        setName(u.name ?? "");
        setPhone(u.phone ?? "");
      } catch {
        if (active) setLoadError("Terjadi kesalahan saat memuat profil.");
      } finally {
        if (active) setLoading(false);
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  async function handleSaveInfo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingInfo(true);
    setInfoMsg(null);

    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_INFO",
          name,
          phone,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setInfoMsg({ ok: false, text: data.message || "Gagal menyimpan profil." });
        return;
      }

      if (data.user) {
        setProfile(data.user);
        setName(data.user.name ?? "");
        setPhone(data.user.phone ?? "");
      }
      await update();
      setInfoMsg({ ok: true, text: data.message || "Profil berhasil diperbarui." });
    } catch {
      setInfoMsg({ ok: false, text: "Terjadi kesalahan saat menyimpan profil." });
    } finally {
      setSavingInfo(false);
    }
  }

  async function handleChangePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPassMsg(null);

    if (newPassword !== confirmPassword) {
      setPassMsg({
        ok: false,
        text: "Konfirmasi kata sandi baru tidak cocok.",
      });
      return;
    }

    setSavingPass(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CHANGE_PASSWORD",
          currentPassword,
          newPassword,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setPassMsg({
          ok: false,
          text: data.message || "Gagal memperbarui kata sandi.",
        });
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPassMsg({
        ok: true,
        text: data.message || "Kata sandi berhasil diperbarui.",
      });
    } catch {
      setPassMsg({
        ok: false,
        text: "Terjadi kesalahan saat memperbarui kata sandi.",
      });
    } finally {
      setSavingPass(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f7f4ef] px-6 pb-20 pt-28 text-neutral-900">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-800">
              Akun Tamu
            </p>
            <h1 className="mt-1 text-3xl font-semibold text-neutral-900">
              Kelola Profil
            </h1>
          </div>

          <Link
            href="/my-reservation"
            className="text-sm font-medium text-amber-900 hover:underline"
          >
            ← Reservasi Saya
          </Link>
        </div>

        {loading && (
          <div className="rounded-2xl border border-[#e6dfd5] bg-white p-10 text-center text-sm text-neutral-500">
            Memuat data profil...
          </div>
        )}

        {loadError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {loadError}
          </div>
        )}

        {!loading && profile && (
          <>
            {/* INFORMASI AKUN */}
            <section className="rounded-2xl border border-[#e6dfd5] bg-white p-6 shadow-sm md:p-8">
              <h2 className="text-lg font-semibold text-neutral-900">
                Informasi Pribadi
              </h2>
              <p className="mt-1 text-sm text-neutral-500">
                Data ini digunakan untuk konfirmasi reservasi di Hotel UNIDA Gontor.
              </p>

              {infoMsg && (
                <div
                  className={`mt-4 rounded-xl border px-4 py-3 text-sm ${
                    infoMsg.ok
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-red-200 bg-red-50 text-red-700"
                  }`}
                >
                  {infoMsg.text}
                </div>
              )}

              <form onSubmit={handleSaveInfo} className="mt-5 space-y-4">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-neutral-600">
                    Nama Lengkap
                  </span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-xl border border-[#ddd5c9] bg-[#faf8f4] px-3.5 py-2.5 text-sm text-neutral-900 outline-none focus:border-amber-900 focus:bg-white"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-neutral-600">
                    Email (tidak dapat diubah)
                  </span>
                  <input
                    type="email"
                    disabled
                    value={profile.email}
                    className="w-full cursor-not-allowed rounded-xl border border-[#e6dfd5] bg-neutral-100 px-3.5 py-2.5 text-sm text-neutral-500"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-neutral-600">
                    Nomor Telepon / WhatsApp
                  </span>
                  <input
                    type="tel"
                    placeholder="Contoh: 081234567890"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-xl border border-[#ddd5c9] bg-[#faf8f4] px-3.5 py-2.5 text-sm text-neutral-900 outline-none focus:border-amber-900 focus:bg-white"
                  />
                </label>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={savingInfo}
                    className="rounded-xl bg-[#382d22] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#4c3e30] disabled:opacity-60"
                  >
                    {savingInfo ? "Menyimpan..." : "Simpan Perubahan"}
                  </button>
                </div>
              </form>
            </section>

            {/* UBAH KATA SANDI */}
            <section className="rounded-2xl border border-[#e6dfd5] bg-white p-6 shadow-sm md:p-8">
              <h2 className="text-lg font-semibold text-neutral-900">
                Ubah Kata Sandi
              </h2>
              <p className="mt-1 text-sm text-neutral-500">
                Gunakan minimal 6 karakter untuk menjaga keamanan akun Anda.
              </p>

              {passMsg && (
                <div
                  className={`mt-4 rounded-xl border px-4 py-3 text-sm ${
                    passMsg.ok
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-red-200 bg-red-50 text-red-700"
                  }`}
                >
                  {passMsg.text}
                </div>
              )}

              <form onSubmit={handleChangePassword} className="mt-5 space-y-4">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-neutral-600">
                    Kata Sandi Saat Ini
                  </span>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full rounded-xl border border-[#ddd5c9] bg-[#faf8f4] px-3.5 py-2.5 text-sm text-neutral-900 outline-none focus:border-amber-900 focus:bg-white"
                  />
                </label>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-neutral-600">
                      Kata Sandi Baru
                    </span>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-xl border border-[#ddd5c9] bg-[#faf8f4] px-3.5 py-2.5 text-sm text-neutral-900 outline-none focus:border-amber-900 focus:bg-white"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-neutral-600">
                      Konfirmasi Kata Sandi Baru
                    </span>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full rounded-xl border border-[#ddd5c9] bg-[#faf8f4] px-3.5 py-2.5 text-sm text-neutral-900 outline-none focus:border-amber-900 focus:bg-white"
                    />
                  </label>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={savingPass}
                    className="rounded-xl border border-[#382d22] bg-white px-5 py-2.5 text-sm font-semibold text-[#382d22] transition hover:bg-[#f6f3ee] disabled:opacity-60"
                  >
                    {savingPass ? "Memperbarui..." : "Perbarui Kata Sandi"}
                  </button>
                </div>
              </form>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
