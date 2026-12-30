import MetalKit
import SwiftUI

/// The water behind every screen: the same moving dye the website draws
/// (cloudflare/frontend/src/loom/water/fragmentShader.ts). Change one, change
/// all three. Drawn at one pixel per point and 30 frames a second, because it
/// is soft anyway and a phone should not get warm. Still when the person, or
/// a low battery, asks for less motion.
struct Water: UIViewRepresentable {
    @Environment(\.accessibilityReduceMotion) private var still

    func makeUIView(context: Context) -> WaterView { WaterView() }
    func updateUIView(_ view: WaterView, context: Context) { view.still = still }
}

final class WaterView: MTKView, MTKViewDelegate {
    var still = false { didSet { if still != oldValue { settle() } } }

    // Compiled on the phone, once: the source is text, so no Metal compiler is needed to build the app.
    private static let gpu: (device: MTLDevice, queue: MTLCommandQueue, pipe: MTLRenderPipelineState)? = {
        guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue(),
              let library = try? device.makeLibrary(source: source, options: nil) else { return nil }
        let d = MTLRenderPipelineDescriptor()
        d.vertexFunction = library.makeFunction(name: "whole")
        d.fragmentFunction = library.makeFunction(name: "water")
        d.colorAttachments[0].pixelFormat = .bgra8Unorm
        return (try? device.makeRenderPipelineState(descriptor: d)).map { (device, queue, $0) }
    }()
    /// One clock for every screen, so the water does not jump from page to page.
    private static let born = CACurrentMediaTime()
    static var works: Bool { gpu != nil }

    init() {
        super.init(frame: .zero, device: Self.gpu?.device)
        delegate = self
        backgroundColor = UIColor(Deep.ground)
        isUserInteractionEnabled = false
        isAccessibilityElement = false
        preferredFramesPerSecond = 30
        NotificationCenter.default.addObserver(self, selector: #selector(power), name: .NSProcessInfoPowerStateDidChange, object: nil)
        settle()
    }
    required init(coder: NSCoder) { fatalError("not from a storyboard") }

    @objc private func power() { DispatchQueue.main.async { self.settle() } }
    override func didMoveToWindow() { super.didMoveToWindow(); contentScaleFactor = 1; settle() }

    private var quiet: Bool { still || ProcessInfo.processInfo.isLowPowerModeEnabled }
    private func settle() {
        enableSetNeedsDisplay = quiet
        isPaused = quiet || window == nil || Self.gpu == nil
        if quiet { setNeedsDisplay() }
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) { if quiet { setNeedsDisplay() } }
    func draw(in view: MTKView) {
        guard let gpu = Self.gpu, let pass = currentRenderPassDescriptor, let drawable = currentDrawable,
              let buffer = gpu.queue.makeCommandBuffer(), let pen = buffer.makeRenderCommandEncoder(descriptor: pass) else { return }
        var facts = SIMD4<Float>(Float(drawableSize.width), Float(drawableSize.height), quiet ? 8 : Float(CACurrentMediaTime() - Self.born) + 8, 0)
        pen.setRenderPipelineState(gpu.pipe)
        pen.setFragmentBytes(&facts, length: MemoryLayout.size(ofValue: facts), index: 0)
        pen.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
        pen.endEncoding()
        buffer.present(drawable)
        buffer.commit()
    }

    private static let source = """
    #include <metal_stdlib>
    using namespace metal;
    vertex float4 whole(uint i [[vertex_id]]) { return float4(i == 1 ? 3.0 : -1.0, i == 2 ? 3.0 : -1.0, 0.0, 1.0); }
    static float hash(float2 p) { p = fract(p*float2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
    static float noise(float2 p) {
        float2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+float2(1,0)),f.x), mix(hash(i+float2(0,1)),hash(i+float2(1,1)),f.x), f.y);
    }
    static float fbm(float2 p) {
        float v = 0.0, a = 0.5; float2x2 m = float2x2(float2(1.6,1.2), float2(-1.2,1.6));
        for (int i = 0; i < 6; i++) { v += a*noise(p); p = m*p; a *= 0.5; }
        return v;
    }
    fragment float4 water(float4 at [[position]], constant float4 &facts [[buffer(0)]]) {
        float2 uv = float2(at.x/facts.x, 1.0 - at.y/facts.y);
        float2 p = float2(uv.x*facts.x/facts.y, uv.y);
        float d = 1.0 - uv.y, t = facts.z*0.045;
        float2 q = float2(fbm(p*1.6 + float2(0.0,-t)), fbm(p*1.6 + float2(5.2,1.3) - float2(0.0,t)));
        float2 r = float2(fbm(p*1.6 + 3.2*q + float2(1.7,9.2)), fbm(p*1.6 + 3.2*q + float2(8.3,2.8)));
        float dens = smoothstep(0.30, 0.92, fbm(p*1.9 + 3.6*r - float2(0.0,t*1.4)));
        float ramp = clamp(d + (r.x-0.5)*0.22 + (q.y-0.5)*0.10, 0.0, 1.0);
        float3 woad = float3(0.32,0.54,0.60), iron = float3(0.30,0.40,0.45), indigo = float3(0.15,0.27,0.43);
        float3 col = ramp < 0.42 ? mix(woad, iron, smoothstep(0.20,0.42,ramp)) : mix(iron, indigo, smoothstep(0.62,0.82,ramp));
        float3 c = mix(float3(0.026,0.066,0.090), col*2.0, dens*mix(1.05, 1.42, sqrt(max(uv.y,0.0))));
        float caust = pow(max(fbm(float2(p.x*9.0 + t*2.2, p.y*3.0 - t)), 0.0), 2.0);
        c += float3(0.55,0.80,0.70) * caust * smoothstep(0.0,0.42,uv.y) * 0.17;
        c *= mix(0.92, 0.78, d) * smoothstep(1.45, 0.30, length(uv-0.5));
        c = (pow(max(c,0.0), float3(0.92))-0.5)*1.14 + 0.5;
        c = max(mix(float3(dot(c, float3(0.299,0.587,0.114))), c, 1.12), 0.0);
        // The veil that keeps words readable: heaviest behind the text and under the clock.
        float veil = mix(0.74, 0.50, smoothstep(0.35, 0.95, length((uv - float2(0.5,0.62)) * float2(1.0,1.1))));
        veil = mix(veil, 1.0, smoothstep(0.86, 1.0, uv.y));
        c = mix(c, float3(0.027,0.051,0.078), veil);
        return float4(c, 1.0);
    }
    """
}
