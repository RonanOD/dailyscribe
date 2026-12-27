import Link from "next/link";
import { auth } from "@/auth";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ signup?: string }> }) {
  const session = await auth();
  const { signup } = await searchParams;
  return (
    <main className="landing">
      <section className="card">
        <h1>
          <a className="heading-link" href="https://dailyscribe.ca/">
            Daily Scribe
          </a>
        </h1>
        <p className="tagline">Your daily crossword, news, and more — delivered to your Kindle.</p>
        {signup === "disposable" && !session ? (
          <p className="tagline" role="alert">
            That looks like a throwaway email address. Please sign up with an address you keep: it&apos;s
            where your sign-in links and any delivery problems go.
          </p>
        ) : null}
                <Link className="button" href="/dashboard">
          {session ? "Go to dashboard" : "Sign in"}
        </Link>
      </section>
    </main>
  );
}
