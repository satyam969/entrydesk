import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
const money = (n) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    n / 100,
  );
const localDate = (s) => new Date(s).toLocaleString();
const data = (f) => Object.fromEntries(new FormData(f));
const filterNames = {
  name: "Event name",
  venue: "Venue",
  category: "Category",
  from: "From",
  to: "Until",
  minPrice: "Min ₹",
  maxPrice: "Max ₹",
};
function App() {
  const [session, setSession] = useState(() =>
    JSON.parse(sessionStorage.getItem("session") || "null"),
  );
  const [page, setPage] = useState("Events"),
    [register, setRegister] = useState(false),
    [msg, say] = useState(""),
    [rows, setRows] = useState([]),
    [filter, setFilter] = useState({}),
    [edit, setEdit] = useState(null),
    [revision, refresh] = useState(0),
    [busy, setBusy] = useState(false);
  function login(value) {
    sessionStorage.setItem("session", JSON.stringify(value));
    setSession(value);
    setPage("Events");
    setRows([]);
    setEdit(null);
  }
  async function api(path, method = "GET", body) {
    const r = await fetch("/api" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(session ? { Authorization: "Bearer " + session.token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) {
      if (r.status === 401 && session) login(null);
      throw Error((await r.json()).error);
    }
    return r.status === 204 ? null : r.json();
  }
  const run = (fn) => async (ev) => {
    ev.preventDefault();
    if (busy) return;
    setBusy(true);
    say("");
    try {
      await fn(ev.currentTarget);
      refresh((n) => n + 1);
    } catch (e) {
      say(e.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!session) return;
    let active = true;
    setRows([]);
    api(
      page === "My bookings"
        ? "/bookings/me"
        : "/events/search?" +
            new URLSearchParams(page === "Events" ? filter : {}),
    )
      .then((r) => active && setRows(r))
      .catch((e) => active && say(e.message));
    return () => {
      active = false;
    };
  }, [session, page, filter, revision]);
  const auth = run(async (form) => {
    const body = data(form);
    if (register) await api("/auth/register", "POST", body);
    login(await api("/auth/login", "POST", body));
  });
  const admin = page === "Manage";
  return (
    <>
      <header>
        <strong>Entrydesk</strong>
        {session && (
          <nav>
            {[
              "Events",
              "My bookings",
              ...(session.role === "admin" ? ["Manage"] : []),
            ].map((p) => (
              <button
                aria-current={p === page ? "page" : undefined}
                key={p}
                onClick={() => {
                  setPage(p);
                  say("");
                }}
              >
                {p}
              </button>
            ))}
            <button onClick={() => login(null)}>Sign out</button>
          </nav>
        )}
      </header>
      <main>
        <h1>{session ? page : register ? "Create account" : "Sign in"}</h1>
        {msg && <p role="status">{msg}</p>}
        {!session ? (
          <form onSubmit={auth} className="panel grid gap-4 max-w-md">
            <label>
              Email
              <input type="email" name="email" required />
            </label>
            <label>
              Password
              <input type="password" minLength="8" name="password" required />
            </label>
            <button disabled={busy}>
              {register ? "Create account" : "Sign in"}
            </button>
            <button
              type="button"
              className="light"
              onClick={() => setRegister(!register)}
            >
              {register ? "Use existing account" : "Create an account"}
            </button>
          </form>
        ) : (
          <>
            {page === "Events" && (
              <form
                className="filters"
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = data(e.target);
                  for (const k in q) {
                    if (!q[k]) delete q[k];
                    else if (k === "from" || k === "to")
                      q[k] = new Date(q[k]).toISOString();
                  }
                  setFilter(q);
                }}
              >
                {Object.entries(filterNames).map(([k, label]) => (
                  <label key={k}>
                    {label}
                    <input
                      name={k}
                      type={
                        ["from", "to"].includes(k)
                          ? "datetime-local"
                          : k.endsWith("Price")
                            ? "number"
                            : "text"
                      }
                      min="0"
                      step="any"
                    />
                  </label>
                ))}
                <button>Search</button>
              </form>
            )}
            {admin && (
              <EventForm
                key={edit?._id || "add"}
                edit={edit}
                stop={() => setEdit(null)}
                busy={busy}
                save={run(async (form) => {
                  const d = data(form);
                  d.pricePaise = Math.round(Number(d.price) * 100);
                  delete d.price;
                  d.startsAt = new Date(d.startsAt).toISOString();
                  if (!edit) d.seats = Number(d.seats);
                  await api(
                    "/events" + (edit ? "/" + edit._id : ""),
                    edit ? "PUT" : "POST",
                    d,
                  );
                  form.reset();
                  setEdit(null);
                  say("Event saved");
                })}
              />
            )}
            <div className="cards">
              {rows.map((r) => (
                <article key={r._id}>
                  <small>{r.category || r.status}</small>
                  <h2>{r.name || r.eventName}</h2>
                  <p>
                    {localDate(r.startsAt)} {r.venue && " · " + r.venue}
                  </p>
                  {page === "My bookings" ? (
                    <>
                      <p>
                        {r.tickets} ticket(s) · {money(r.totalPaise)}
                      </p>
                      {r.status === "confirmed" &&
                        new Date(r.startsAt) > new Date() && (
                          <button
                            disabled={busy}
                            onClick={run(async () => {
                              await api(
                                "/bookings/" + r._id + "/cancel",
                                "POST",
                              );
                              say("Booking cancelled");
                            })}
                          >
                            Cancel booking
                          </button>
                        )}
                    </>
                  ) : (
                    <>
                      <p>
                        {money(r.pricePaise)} · {r.seats} seats available
                      </p>
                      {admin ? (
                        <>
                          <button
                            onClick={() => {
                              setEdit(r);
                              window.scrollTo(0, 0);
                            }}
                          >
                            Edit
                          </button>{" "}
                          <button
                            className="light"
                            onClick={run(async () => {
                              if (confirm("Delete this event?"))
                                await api("/events/" + r._id, "DELETE");
                            })}
                          >
                            Delete
                          </button>
                        </>
                      ) : null}
                      <form
                        className="action"
                        onSubmit={run(async (form) => {
                          const n = Number(data(form).count);
                          await api(
                            "/events/" +
                              r._id +
                              (admin ? "/add-seats" : "/book"),
                            "POST",
                            admin ? { seats: n } : { tickets: n },
                          );
                          say(admin ? "Seats added" : "Booking confirmed");
                        })}
                      >
                        <label>
                          {admin ? "Seats" : "Tickets"}
                          <input
                            name="count"
                            type="number"
                            min="1"
                            max={admin ? 1000000 : r.seats}
                            defaultValue="1"
                            required
                          />
                        </label>
                        <button
                          disabled={
                            busy ||
                            (!admin &&
                              (r.seats === 0 ||
                                new Date(r.startsAt) <= new Date()))
                          }
                        >
                          {admin ? "Add seats" : "Book"}
                        </button>
                      </form>
                    </>
                  )}
                </article>
              ))}
            </div>
            {!rows.length && (
              <p>
                {page === "My bookings"
                  ? "No bookings to show."
                  : "No upcoming events found."}
              </p>
            )}
          </>
        )}
      </main>
    </>
  );
}
function EventForm({ edit, save, busy, stop }) {
  const local = edit
    ? new Date(
        new Date(edit.startsAt).getTime() -
          new Date(edit.startsAt).getTimezoneOffset() * 60000,
      )
        .toISOString()
        .slice(0, 16)
    : "";
  return (
    <form className="filters" onSubmit={save}>
      {["code", "name", "venue", "category"].map((k) => (
        <label key={k}>
          {k}
          <input name={k} defaultValue={edit?.[k]} required />
        </label>
      ))}
      <label>
        Event starts
        <input
          type="datetime-local"
          name="startsAt"
          defaultValue={local}
          required
        />
      </label>
      <label>
        Ticket price ₹
        <input
          type="number"
          min="0"
          step=".01"
          name="price"
          defaultValue={edit?.pricePaise / 100 || 0}
          required
        />
      </label>
      {!edit && (
        <label>
          Seats
          <input type="number" min="0" name="seats" required />
        </label>
      )}
      <button disabled={busy}>{edit ? "Save changes" : "Create event"}</button>
      {edit && (
        <button type="button" onClick={stop}>
          Discard edit
        </button>
      )}
    </form>
  );
}
createRoot(document.getElementById("root")).render(<App />);
