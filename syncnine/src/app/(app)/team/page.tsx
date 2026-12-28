import type { Metadata } from "next";
import { changePasswordAction } from "@/app/actions/auth";
import {
  addStaffAction,
  changeRoleAction,
  passwordLinkAction,
  removeStaffAction,
  saveWorkspaceAction
} from "@/app/actions/team";
import { ActionForm } from "@/components/ActionForm";
import { Pill, ViewHead } from "@/components/ui";
import { mustAnswer } from "@/lib/answers";
import { staffClient } from "@/lib/db/server";
import { getSettings } from "@/lib/settings";
import { requireStaff } from "@/lib/staff";

export const metadata: Metadata = { title: "Team and password" };

const roleNames = { owner: "Owner", admin: "Admin", agent: "Agent" } as const;
const ghost = "anc-button anc-button-small anc-button-ghost";

export default async function Page() {
  const staff = await requireStaff();
  const [settings, db] = await Promise.all([getSettings(), staffClient()]);
  const { data: team, error } = await db.from("staff").select("user_id, name, role").order("name");
  mustAnswer({ error });
  const owner = staff.role === "owner";
  return (
    <div className="anc-social-view">
      <ViewHead title="Team and password" text="Who can sign in, what each person can change, and your own password." />
      <div className="anc-grid-2">
        <section className="anc-box" aria-labelledby="team-list">
          <h2 id="team-list">Team</h2>
          <p className="anc-field-help">
            Agents answer chats, comments and direct messages. Admins also run campaigns, rules, templates, forms, posts
            and connections. The owner also manages the team.
          </p>
          <ul className="anc-rows">
            {(team ?? []).map((member) => (
              <li key={member.user_id}>
                <span>
                  <strong>{member.name}</strong>{" "}
                  <Pill tone={member.role === "owner" ? "ink" : "plain"}>
                    {roleNames[member.role as keyof typeof roleNames]}
                  </Pill>
                  {member.user_id === staff.userId && <span className="anc-table-sub">You</span>}
                </span>
                {owner && member.user_id !== staff.userId && (
                  <span className="anc-row-actions">
                    <ActionForm
                      action={changeRoleAction}
                      className="anc-row-actions anc-fields"
                      submit="Save role"
                      buttonClass={ghost}
                    >
                      <input type="hidden" name="member" value={member.user_id} />
                      <label className="visually-hidden" htmlFor={`role-${member.user_id}`}>
                        Role for {member.name}
                      </label>
                      <select id={`role-${member.user_id}`} name="role" defaultValue={member.role}>
                        <option value="agent">Agent</option>
                        <option value="admin">Admin</option>
                        <option value="owner">Owner</option>
                      </select>
                    </ActionForm>
                    <ActionForm
                      action={passwordLinkAction}
                      className="anc-row-actions"
                      submit="New password link"
                      busy="Making..."
                      buttonClass={ghost}
                    >
                      <input type="hidden" name="member" value={member.user_id} />
                    </ActionForm>
                    <ActionForm
                      action={removeStaffAction}
                      className="anc-row-actions"
                      submit="Remove"
                      busy="Removing..."
                      buttonClass={ghost}
                      confirm={`Remove ${member.name}? They won't be able to sign in.`}
                    >
                      <input type="hidden" name="member" value={member.user_id} />
                    </ActionForm>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {owner && (
            <ActionForm action={addStaffAction} submit="Add to the team" busy="Adding..." resetOnDone>
              <h3>Add someone</h3>
              <label htmlFor="new-name">Name</label>
              <input id="new-name" name="name" maxLength={80} required autoComplete="off" />
              <label htmlFor="new-email">Email</label>
              <input id="new-email" name="email" type="email" maxLength={254} required autoComplete="off" />
              <label htmlFor="new-role">Role</label>
              <select id="new-role" name="role" defaultValue="agent">
                <option value="agent">Agent</option>
                <option value="admin">Admin</option>
                <option value="owner">Owner</option>
              </select>
              <label htmlFor="new-password">First password</label>
              <input
                id="new-password"
                name="password"
                type="password"
                minLength={10}
                maxLength={200}
                required
                autoComplete="new-password"
              />
            </ActionForm>
          )}
        </section>
        <div className="anc-stack">
          <section className="anc-box" aria-labelledby="my-password">
            <h2 id="my-password">Your password</h2>
            <p className="anc-field-help">Signed in as {staff.email}.</p>
            <ActionForm action={changePasswordAction} submit="Change password" busy="Changing..." resetOnDone>
              <label htmlFor="current-password">Current password</label>
              <input id="current-password" name="current" type="password" required autoComplete="current-password" />
              <label htmlFor="new-password-1">New password (at least 10 characters)</label>
              <input
                id="new-password-1"
                name="password"
                type="password"
                minLength={10}
                maxLength={200}
                required
                autoComplete="new-password"
              />
              <label htmlFor="new-password-2">New password again</label>
              <input
                id="new-password-2"
                name="repeat"
                type="password"
                minLength={10}
                maxLength={200}
                required
                autoComplete="new-password"
              />
            </ActionForm>
          </section>
          {staff.role !== "agent" && (
            <section className="anc-box" aria-labelledby="workspace">
              <h2 id="workspace">Workspace</h2>
              <ActionForm action={saveWorkspaceAction} submit="Save">
                <label htmlFor="business-name">Business name</label>
                <input
                  id="business-name"
                  name="business_name"
                  maxLength={80}
                  required
                  defaultValue={settings.business_name}
                />
                <label htmlFor="reply-minutes">Mark a chat &quot;Reply due&quot; after (minutes)</label>
                <input
                  id="reply-minutes"
                  name="reply_within_minutes"
                  type="number"
                  min={1}
                  max={1440}
                  required
                  defaultValue={settings.reply_within_minutes}
                />
              </ActionForm>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
