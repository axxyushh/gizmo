import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CREATOR } from "@/lib/creator";
import { runTool } from "@/lib/tools/executor";
import { useAssistant } from "@/stores/assistant";
import { useTasks } from "@/stores/tasks";

const signal = () => new AbortController().signal;
const pending = () => useAssistant.getState().confirmations[0];

afterEach(() => vi.unstubAllGlobals());

describe("tool execution", () => {
  beforeEach(() => useTasks.getState().clear());

  it("rejects unknown tools and invalid arguments", async () => {
    expect((await runTool("run_shell", { cmd: "ls" }, signal())).error).toMatch(/Unknown tool/);
    expect((await runTool("toString", {}, signal())).error).toMatch(/Unknown tool/);
    expect((await runTool("create_task", { title: 5 }, signal())).error).toMatch(/Invalid arguments/);
    expect(useTasks.getState().tasks).toHaveLength(0);
  });

  it("deletes only after approval, and marks deletion as click-only", async () => {
    const task = useTasks.getState().add({ kind: "task", title: "Keep me", dueAt: null });
    const declined = runTool("delete_task", { id: task.id }, signal());
    expect(pending()?.sensitive).toBe(true);
    useAssistant.getState().settleConfirmation(pending()!.id, false);
    expect((await declined).error).toMatch(/not approve/);
    expect(useTasks.getState().tasks).toHaveLength(1);

    const approved = runTool("delete_task", { id: task.id }, signal());
    useAssistant.getState().settleConfirmation(pending()!.id, true);
    expect(await approved).toMatchObject({ output: { deleted: task.id } });
    expect(useTasks.getState().tasks).toHaveLength(0);
  });

  it("drops the confirmation when the model cancels the call", async () => {
    const task = useTasks.getState().add({ kind: "task", title: "Keep me", dueAt: null });
    const controller = new AbortController();
    const result = runTool("delete_task", { id: task.id }, controller.signal);
    controller.abort();
    expect((await result).error).toBeDefined();
    expect(pending()).toBeUndefined();
    expect(useTasks.getState().tasks).toHaveLength(1);
  });

  it("settles an approved confirmation as true and a declined one as false", async () => {
    const approved = useAssistant.getState().requestConfirmation({
      title: "Approve this action?", detail: "Details", confirmLabel: "Approve", sensitive: false,
    });
    const approvedId = pending()!.id;
    useAssistant.getState().settleConfirmation(approvedId, true);
    await expect(approved).resolves.toBe(true);

    const declined = useAssistant.getState().requestConfirmation({
      title: "Approve this action?", detail: "Details", confirmLabel: "Approve", sensitive: false,
    });
    const declinedId = pending()!.id;
    useAssistant.getState().settleConfirmation(declinedId, false);
    await expect(declined).resolves.toBe(false);
  });

  it("asks for confirmation before opening the creator website", async () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    const result = runTool("open_url", { url: CREATOR.site }, signal());

    expect(pending()).toMatchObject({
      title: `Open ${CREATOR.name}'s website?`,
      detail: CREATOR.site,
      sensitive: true,
    });
    expect(open).not.toHaveBeenCalled();

    useAssistant.getState().settleConfirmation(pending()!.id, true);
    expect(await result).toMatchObject({ output: { opened: CREATOR.site } });
    expect(open).toHaveBeenCalledWith(CREATOR.site, "_blank", "noopener,noreferrer");
  });
});
