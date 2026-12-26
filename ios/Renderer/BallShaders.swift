// port of src/render/webgl/shaders, compiled at run time so that a build needs no Metal toolchain

enum BallShaders {
  static let source = """
    #include <metal_stdlib>
    using namespace metal;

    struct Uniforms {
      float4 frame;
      float4 code;
      float4 shape;
      float4 spark;
      float4 glint;
      float4 look;
      float4 glow;
      float4 backdrop;
      float4 first;
      float4 second;
      float4 third;
    };

    struct Spark {
      float4 position;
      float4 variation;
    };

    struct QuadVertex {
      float4 position [[position]];
    };

    struct SparkVertex {
      float4 position [[position]];
      float size [[point_size]];
      float3 color;
    };

    constexpr sampler repeating(filter::linear, address::repeat);
    constexpr sampler clamped(filter::linear, address::clamp_to_edge);

    constant float leanSine = 0.8912;
    constant float leanCosine = 0.4536;
    constant float fullTurn = 6.283185307;
    constant float evenReach = 0.8;
    constant float evenSide = 128.0;
    constant float evenRings = 64.0;

    static float random(float2 seed) {
      float2 p = fract(seed * float2(443.897, 441.423));
      p += dot(p, p.yx + 19.19);
      return fract((p.x + p.y) * p.x);
    }

    static float codeLight(texture2d<float> field, constant Uniforms& u, float2 ball) {
      float2 turned = float2(u.code.y * ball.x + u.code.z * ball.y, u.code.y * ball.y - u.code.z * ball.x);
      float2 light = field.sample(repeating, turned / 2.0, level(0.0)).xy;
      return mix(light.x, light.y, u.code.x);
    }

    static float ballLight(constant float* table, float radius) {
      if (radius >= 1.0) { return 0.0; }
      float x = radius * 96.0 - 0.5;
      int index = int(clamp(floor(x), 0.0, 94.0));
      return mix(table[index], table[index + 1], clamp(x - float(index), 0.0, 1.0));
    }

    vertex QuadVertex quadVertex(uint id [[vertex_id]]) {
      QuadVertex out;
      out.position = float4(id == 1 ? 3.0 : -1.0, id == 2 ? 3.0 : -1.0, 0.0, 1.0);
      return out;
    }

    fragment float4 skyFragment(QuadVertex in [[stage_in]], constant Uniforms& u [[buffer(0)]]) {
      float2 q = (in.position.xy - u.frame.xy * 0.5) / u.frame.z;
      float radius = length(q);
      float drift = length(q - float2(1.4 * sin(u.frame.w * 0.03), -0.8));
      float3 sky = u.backdrop.xyz;
      sky += u.glow.w * u.glow.xyz * 0.006 * exp(-radius * radius * 0.6);
      sky += u.glow.w * u.glow.xyz * 0.004 * exp(-drift * drift * 0.5);
      return float4(sky, 1.0);
    }

    vertex SparkVertex sparkVertex(uint id [[vertex_id]],
                                   const device Spark* sparks [[buffer(0)]],
                                   constant Uniforms& u [[buffer(1)]],
                                   constant float4& cloud [[buffer(2)]],
                                   texture2d<float> field [[texture(0)]]) {
      SparkVertex out;
      float4 place = sparks[id].position;
      float4 variation = sparks[id].variation;
      float time = u.frame.w;
      float life = 1.0;
      if (u.spark.x < 0.999) {
        float beat = time * u.spark.y * (0.75 + 0.5 * variation.z) + variation.w * 37.0;
        float cycle = floor(beat);
        float phase = (beat - cycle) / u.spark.x;
        if (phase >= 1.0) {
          out.position = float4(2.0, 2.0, 0.0, 1.0);
          out.size = 0.0;
          out.color = float3(0.0, 0.0, 0.0);
          return out;
        }
        life = smoothstep(0.0, 0.3, phase) * (1.0 - smoothstep(0.7, 1.0, phase)) / (0.7 * u.spark.x);
        place.x = fract(place.x + fract(sin(cycle * 12.9898 + variation.w * 78.233) * 43758.5453));
        place.y = fract(place.y + fract(sin(cycle * 39.3468 + variation.w * 11.135) * 24634.6345));
      }
      float flash = pow(0.5 + 0.5 * sin(time * u.spark.w * (0.6 + 0.8 * variation.z) + variation.w * 90.0), 8.0);
      float twinkle = life * (1.0 + u.spark.z * (flash - 0.1964));

      float height = place.x * 2.0 - 1.0;
      float across = sqrt(max(0.0, 1.0 - height * height));
      float depth = pow(place.w, 1.0 / 3.0) * (0.4 + 0.58 * variation.x);
      float longitude = place.y * fullTurn;
      float3 ball = depth * float3(across * cos(longitude), across * sin(longitude), height);
      float shell = (floor(depth * cloud.z) + 0.5) / cloud.z;
      float way = 14.0 * shell;
      float3 axis = float3(leanSine * cos(way), leanSine * sin(way), leanCosine);
      float turn = time * u.shape.z * 0.1 * (0.5 / (0.22 + shell));
      ball = ball * cos(turn) + cross(axis, ball) * sin(turn) + axis * dot(axis, ball) * (1.0 - cos(turn));

      float near = 0.55 + 0.45 * ball.z;
      float pick = fract(variation.z * 13.0 + variation.w * 5.0);
      float3 color = pick < u.first.w ? u.first.xyz : pick < u.second.w ? u.second.xyz : u.third.xyz;
      float keep = variation.y > u.glint.x ? u.glint.y : u.glint.z;
      float relative = (0.0058 + 0.0034 * place.z) / 0.0075;
      float drift = time * (0.5 + place.z) + variation.x * 100.0;
      float wander = (0.006 + 0.01 * place.w) * u.shape.y;
      float2 seen = (ball.xy + wander * float2(sin(drift), cos(drift))) * u.code.w;
      float behind = ball.z * 0.7 * u.code.w;
      seen += behind * u.shape.w * float2(sin(time * 0.43), cos(time * 0.31));
      float perspective = u.shape.x / (u.shape.x - behind);
      float light = codeLight(field, u, seen * perspective / u.code.w);
      float size = (0.0058 + 0.0034 * place.z) * cloud.x * (0.75 + 0.5 * near);
      color *= near * 1.3 * light * keep * twinkle / (relative * relative) * 0.62 * cloud.y;
      float sigma = size * 0.5 * perspective * u.frame.z;
      float drawn = max(sigma, 0.62);
      color *= (sigma * sigma) / (drawn * drawn);

      float2 pixel = u.frame.xy * 0.5 + seen * perspective * u.frame.z;
      out.position = float4(pixel.x / u.frame.x * 2.0 - 1.0, 1.0 - pixel.y / u.frame.y * 2.0, 0.0, 1.0);
      out.size = 6.0 * drawn;
      out.color = color;
      return out;
    }

    fragment float4 sparkFragment(SparkVertex in [[stage_in]], float2 at [[point_coord]]) {
      float2 q = (at * 2.0 - 1.0) * 3.0;
      float weight = exp(-0.5 * dot(q, q));
      return float4(in.color * (weight < 0.011 ? 0.0 : weight), 0.0);
    }

    fragment float4 gatherFragment(QuadVertex in [[stage_in]],
                                   constant Uniforms& u [[buffer(0)]],
                                   constant float* table [[buffer(1)]],
                                   texture2d<float> scene [[texture(0)]],
                                   texture2d<float> field [[texture(1)]]) {
      float cell = 2.0 * evenReach / evenSide;
      float2 q = in.position.xy * cell - evenReach;
      float3 shown = float3(0.0, 0.0, 0.0);
      for (int row = -2; row <= 2; row++) {
        for (int column = -2; column <= 2; column++) {
          float2 point = q + float2(float(column), float(row)) * 0.2 * cell;
          float2 uv = (u.frame.xy * 0.5 + point * u.frame.z) / u.frame.xy;
          float3 x = scene.sample(clamped, uv, level(0.0)).xyz * u.look.x;
          shown += x / max(1.0, max(x.x, max(x.y, x.z)));
        }
      }
      float2 ball = q / u.code.w;
      return float4(shown / 25.0, ballLight(table, length(ball)) * codeLight(field, u, ball));
    }

    fragment float4 blurFragment(QuadVertex in [[stage_in]],
                                 constant int2& along [[buffer(0)]],
                                 texture2d<float> source [[texture(0)]]) {
      float4 sum = float4(0.0, 0.0, 0.0, 0.0);
      float total = 0.0;
      int2 middle = int2(int(in.position.x), int(in.position.y));
      for (int offset = -5; offset <= 5; offset++) {
        float weight = exp(-0.5 * float(offset * offset) / 2.56);
        int x = clamp(middle.x + offset * along.x, 0, 127);
        int y = clamp(middle.y + offset * along.y, 0, 127);
        sum += weight * source.read(uint2(uint(x), uint(y)));
        total += weight;
      }
      return sum / total;
    }

    fragment float4 ringFragment(QuadVertex in [[stage_in]], texture2d<float> source [[texture(0)]]) {
      float radius = in.position.x / evenRings;
      float4 sum = float4(0.0, 0.0, 0.0, 0.0);
      for (int step = 0; step < 96; step++) {
        float angle = float(step) * fullTurn / 96.0;
        sum += source.sample(clamped, 0.5 + 0.5 * radius * float2(cos(angle), sin(angle)), level(0.0));
      }
      return sum / 96.0;
    }

    fragment float4 shrinkFragment(QuadVertex in [[stage_in]],
                                   constant float4& sizes [[buffer(0)]],
                                   texture2d<float> source [[texture(0)]]) {
      float2 uv = in.position.xy / sizes.zw;
      float2 texel = sizes.xy;
      float3 color = source.sample(clamped, uv, level(0.0)).xyz * 4.0;
      color += source.sample(clamped, uv + texel * float2(-1.0, -1.0), level(0.0)).xyz;
      color += source.sample(clamped, uv + texel * float2(1.0, -1.0), level(0.0)).xyz;
      color += source.sample(clamped, uv + texel * float2(-1.0, 1.0), level(0.0)).xyz;
      color += source.sample(clamped, uv + texel * float2(1.0, 1.0), level(0.0)).xyz;
      return float4(color / 8.0, 1.0);
    }

    fragment float4 growFragment(QuadVertex in [[stage_in]],
                                 constant float4& sizes [[buffer(0)]],
                                 texture2d<float> source [[texture(0)]]) {
      float2 uv = in.position.xy / sizes.zw;
      float2 texel = sizes.xy * 0.5;
      float3 color = source.sample(clamped, uv + texel * float2(-2.0, 0.0), level(0.0)).xyz;
      color += source.sample(clamped, uv + texel * float2(2.0, 0.0), level(0.0)).xyz;
      color += source.sample(clamped, uv + texel * float2(0.0, 2.0), level(0.0)).xyz;
      color += source.sample(clamped, uv + texel * float2(0.0, -2.0), level(0.0)).xyz;
      color += 2.0 * source.sample(clamped, uv + texel * float2(-1.0, 1.0), level(0.0)).xyz;
      color += 2.0 * source.sample(clamped, uv + texel * float2(1.0, 1.0), level(0.0)).xyz;
      color += 2.0 * source.sample(clamped, uv + texel * float2(-1.0, -1.0), level(0.0)).xyz;
      color += 2.0 * source.sample(clamped, uv + texel * float2(1.0, -1.0), level(0.0)).xyz;
      return float4(color / 12.0 * 0.9, 1.0);
    }

    fragment float4 lensFragment(QuadVertex in [[stage_in]],
                                 constant Uniforms& u [[buffer(0)]],
                                 texture2d<float> scene [[texture(0)]],
                                 texture2d<float> bloom [[texture(1)]],
                                 texture2d<float> coarse [[texture(2)]],
                                 texture2d<float> rings [[texture(3)]]) {
      float2 at = in.position.xy;
      float2 uv = at / u.frame.xy;
      float2 q = (at - u.frame.xy * 0.5) / u.frame.z;
      float3 light = scene.sample(clamped, uv, level(0.0)).xyz;
      float part = u.backdrop.w * (1.0 - smoothstep(0.63, 0.74, length(q) / u.code.w));
      if (part > 0.0) {
        float4 here = coarse.sample(clamped, 0.5 + 0.5 * q / evenReach, level(0.0));
        float4 ring = rings.sample(clamped, float2(length(q) / evenReach, 0.5), level(0.0));
        float shown = max(1e-5, here.x + here.y + here.z);
        float meant = here.w * (ring.x + ring.y + ring.z) / max(1e-5, ring.w);
        light *= mix(1.0f, clamp(meant / shown, 0.5f, 2.0f), part);
      }
      float3 halo = bloom.sample(clamped, uv, level(0.0)).xyz;
      halo = mix(halo, dot(halo, float3(0.2126, 0.7152, 0.0722)) * u.glow.xyz * 1.6, float3(0.3, 0.3, 0.3));
      light += halo * u.look.y * 0.5;
      float3 exposed = max(light, float3(0.0, 0.0, 0.0)) * u.look.x;
      float3 color = exposed / max(1.0, max(exposed.x, max(exposed.y, exposed.z)));
      float3 display = mix(color * 12.92, 1.055 * pow(color, float3(1.0 / 2.4, 1.0 / 2.4, 1.0 / 2.4)) - 0.055,
                           step(float3(0.0031308, 0.0031308, 0.0031308), color));
      float2 corner = (uv - 0.5) * float2(u.frame.x / u.frame.y, 1.0);
      display *= 1.0 - u.look.z * smoothstep(0.35, 1.05, length(corner));
      display += (random(at + fract(u.frame.w * 7.31) * 113.0) - 0.5) * u.look.w;
      display += (random(at * 1.37 + 17.0) + random(at.yx * 0.91 + 51.0) - 1.0) / 255.0;
      return float4(clamp(display, float3(0.0, 0.0, 0.0), float3(1.0, 1.0, 1.0)), 1.0);
    }
    """
}
