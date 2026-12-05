import type { Metadata } from "next";

/**
 * REVIEW DRAFT: Do not merge or publish before explicit legal/content approval.
 * This page provides deletion instructions, not an automated Meta callback.
 */
export const metadata: Metadata = {
  title: "Datenlöschung / Data deletion | Inserat-AI",
  description:
    "Anleitung zur Löschung von Daten, die im Zusammenhang mit Facebook- und Instagram-Verbindungen in Inserat-AI verarbeitet werden.",
};

const cardStyle = {
  maxWidth: 850,
  margin: "0 auto",
  padding: "clamp(24px, 5vw, 48px)",
  border: "1px solid #e5e7eb",
  borderRadius: 24,
  background: "#ffffff",
  color: "#1f2937",
  lineHeight: 1.75,
} as const;

export default function DataDeletionInstructionsPage() {
  return (
    <main
      style={{
        minHeight: "100vh",
        padding: "48px 20px",
        background: "#f8f6f1",
      }}
    >
      <article style={cardStyle}>
        <p style={{ color: "#a27c36", fontWeight: 700 }}>Inserat-AI</p>
        <h1>Datenlöschung – Facebook und Instagram</h1>
        <p>
          Sie können die Löschung von personenbezogenen Daten beantragen,
          die Inserat-AI im Zusammenhang mit einer verbundenen
          Facebook-Seite oder einem Instagram-Konto verarbeitet.
        </p>

        <h2>So stellen Sie eine Löschanfrage</h2>
        <ol>
          <li>
            Schreiben Sie an{" "}
            <a href="mailto:info@inserat-ai.ch?subject=Datenloeschung%20Meta">
              info@inserat-ai.ch
            </a>{" "}
            mit dem Betreff „Datenlöschung Meta“.
          </li>
          <li>
            Nennen Sie die E-Mail-Adresse Ihres Inserat-AI-Kontos und
            ob Sie die Löschung der Meta-Verbindungsdaten oder Ihres
            gesamten Inserat-AI-Kontos beantragen.
          </li>
          <li>
            Wir prüfen die Berechtigung der Anfrage und informieren Sie
            über die weitere Bearbeitung. Gesetzliche
            Aufbewahrungspflichten können einer vollständigen
            sofortigen Löschung einzelner Daten entgegenstehen.
          </li>
        </ol>
        <p>
          Bitte senden Sie keine Passwörter, Zugriffstokens oder
          Ausweisdokumente unaufgefordert per E-Mail.
        </p>

        <h2>Zugriff bei Meta widerrufen</h2>
        <p>
          Sie können Inserat-AI zusätzlich in den Facebook-Einstellungen
          unter „Apps und Websites“ entfernen. Dadurch wird die
          App-Verknüpfung bei Meta aufgehoben; eine Löschanfrage für
          bereits bei Inserat-AI gespeicherte Daten können Sie über
          die oben genannte E-Mail-Adresse stellen.
        </p>

        <hr style={{ margin: "32px 0", borderColor: "#e5e7eb" }} />

        <section lang="en">
          <h2>Data deletion – Facebook and Instagram</h2>
          <p>
            You can request deletion of personal data that Inserat-AI
            processes in connection with your linked Facebook Page or
            Instagram account.
          </p>
          <h3>How to request deletion</h3>
          <ol>
            <li>
              Email{" "}
              <a href="mailto:info@inserat-ai.ch?subject=Meta%20data%20deletion">
                info@inserat-ai.ch
              </a>{" "}
              with the subject “Meta data deletion”.
            </li>
            <li>
              Provide the email address associated with your Inserat-AI
              account and specify whether you want your Meta connection
              data or your entire Inserat-AI account deleted.
            </li>
            <li>
              We will verify that the request is authorized and provide
              information about how it is handled. Some records may need
              to be retained where required by law.
            </li>
          </ol>
          <p>
            Please do not email passwords, access tokens, or identity
            documents unless specifically requested through a secure
            process.
          </p>
          <h3>Revoke access on Meta</h3>
          <p>
            You can also remove Inserat-AI in your Facebook
            settings under “Apps and Websites”. Removing the app
            revokes its Meta connection; you can separately request
            deletion of data already held by Inserat-AI by email.
          </p>
        </section>

        <p style={{ marginTop: 32 }}>
          <a href="/datenschutz">Datenschutzerklärung / Privacy policy</a>
          {" · "}
          <a href="/">Inserat-AI</a>
        </p>
      </article>
    </main>
  );
}
