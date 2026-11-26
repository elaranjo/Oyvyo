import { capturePngFixture } from './fixtures/capture_png_fixture';
import { describe, it, expect, vi } from "vitest";
import { VisualGroundingTool } from "../ai/visual_grounding_tool";
import type { ModelClient } from "../ai/model_client";

describe("VisualGroundingTool", () => {
  it("should remain unloaded until agent panel is explicitly opened", () => {
    const tool = new VisualGroundingTool();
    expect(tool.isLoaded).toBe(false);

    tool.setAgentPanelState(true);
    expect(tool.isLoaded).toBe(false);

    tool.setAgentPanelState(false);
    expect(tool.isLoaded).toBe(false);
  });

  it("should throw error if groundElement is called with agent panel closed", async () => {
    const tool = new VisualGroundingTool();
    await expect(tool.groundElement(null as any, "canvas play button")).rejects.toThrow(
      "Visual model is not loaded"
    );
  });

  it("should capture single CDP screenshot and return [x, y] coordinates when panel is open", async () => {
    const tool = new VisualGroundingTool();
    const mockModelClient: ModelClient = {
      chat: vi.fn().mockResolvedValue({
        response: JSON.stringify([0.25, 0.3])
      }),
      generate: vi.fn(),
      listModels: vi.fn()
    };

    tool.setAgentPanelState(true, mockModelClient);

    const evaluate = vi
      .fn()
      .mockResolvedValueOnce({ result: { value: { width: 1000, height: 600 } } })
      .mockResolvedValueOnce({ result: { value: "" } })
      .mockResolvedValueOnce({ result: { value: undefined } });
    const mockCdpClient = {
      Runtime: { evaluate },
      Page: {
        captureScreenshot: vi.fn(async () => {
          expect(evaluate).toHaveBeenCalledTimes(1);
          return { data: capturePngFixture('grounding',1000,600) };
        })
      }
    };

    const res = await tool.groundElement(mockCdpClient, "red canvas button");
    expect(mockCdpClient.Page.captureScreenshot).toHaveBeenCalled();
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(evaluate.mock.calls[0][0].expression).not.toContain('getElementById');
    expect(res.x).toBe(250);
    expect(res.y).toBe(180);
    expect(res.confidence).toBe(0);
  });
  it.each(['viewport', 'capture', 'response'])('discards grounding canceled during %s without returning coordinates', async phase => {
    const abort = new AbortController();
    const analyzeImage = vi.fn(async (_image: string, _prompt: string, _model: string, options: any) => {
      expect(options.signal).toBe(abort.signal); abort.abort(); return { response: '[0.25, 0.3]' };
    });
    const client = { analyzeImage, chat: vi.fn(), generate: vi.fn(), listModels: vi.fn() } as unknown as ModelClient;
    const tool = new VisualGroundingTool(); tool.setAgentPanelState(true, client);
    const cdp = { Runtime: { evaluate: vi.fn(async ({ expression }: any) => { if (phase === 'viewport') abort.abort(); return { result: { value: expression.includes('width: innerWidth') ? { width: 100, height: 100 } : null } }; }) },
      Page: { captureScreenshot: vi.fn(async () => { if (phase === 'capture') abort.abort(); return { data: capturePngFixture('cancel-frame',100,100) }; }) } };
    await expect(tool.groundElement(cdp, 'Public target', { signal: abort.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(cdp.Page.captureScreenshot).toHaveBeenCalledTimes(phase === 'viewport' ? 0 : 1);
    expect(analyzeImage).toHaveBeenCalledTimes(phase === 'response' ? 1 : 0);
  });

});

it.each(['malformed','width','height','bytes'])('rejects %s grounding images before model admission',async kind=>{
 const tool=new VisualGroundingTool(),analyzeImage=vi.fn(async()=>({response:'[0.2,0.3]'}));tool.setAgentPanelState(true,{analyzeImage}as any);
 const frame=kind==='malformed'?'invalid':capturePngFixture('g',kind==='width'?101:1,kind==='height'?101:1,kind==='bytes'?1000:0);
 const cdp={Runtime:{evaluate:async()=>({result:{value:{width:1000,height:600}}})},Page:{captureScreenshot:async()=>({data:frame})}};
 await expect(tool.groundElement(cdp,'Public button',{limits:{maxBytes:600,maxWidth:100,maxHeight:100,maxPayloadBytes:2000}}as any)).rejects.toThrow();expect(analyzeImage).not.toHaveBeenCalled();
});
it.each([false,true])('checks UTF8 prompt and image bytes together (multibyte=%s)',async unicode=>{
 const tool=new VisualGroundingTool(),analyzeImage=vi.fn(async()=>({response:'[0.25,0.3]'}));tool.setAgentPanelState(true,{analyzeImage}as any);
 const cdp={Runtime:{evaluate:async()=>({result:{value:{width:1000,height:600}}})},Page:{captureScreenshot:async()=>({data:capturePngFixture('g')})}};
 const call=tool.groundElement(cdp,(unicode?'漢':'x').repeat(80),{limits:{maxBytes:600,maxWidth:100,maxHeight:100,maxPayloadBytes:450}}as any);
 if(unicode){await expect(call).rejects.toThrow();expect(analyzeImage).not.toHaveBeenCalled();}
 else{expect(await call).toMatchObject({x:250,y:180});expect(analyzeImage).toHaveBeenCalledOnce();}
});
