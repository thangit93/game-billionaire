#include <wasm_simd128.h>

enum { FEATURES = 32, HIDDEN = 16, CAPACITY = 32 };

#include "bot-weights.h"

static float inputs[CAPACITY][FEATURES];
static float scores[CAPACITY];

int bot_feature_count(void) { return FEATURES; }
int bot_batch_capacity(void) { return CAPACITY; }
float *bot_input_buffer(void) { return &inputs[0][0]; }
float *bot_score_buffer(void) { return scores; }

static float dot(const float *row, const float *weights) {
    v128_t sum = wasm_f32x4_splat(0);
    for (int i = 0; i < FEATURES; i += 4) {
        sum = wasm_f32x4_add(sum, wasm_f32x4_mul(wasm_v128_load(row + i), wasm_v128_load(weights + i)));
    }
    return wasm_f32x4_extract_lane(sum, 0) + wasm_f32x4_extract_lane(sum, 1)
        + wasm_f32x4_extract_lane(sum, 2) + wasm_f32x4_extract_lane(sum, 3);
}

void score_bot_actions(int count) {
    if (count < 0 || count > CAPACITY) return;
    for (int row = 0; row < count; row++) {
        float output = output_bias;
        for (int neuron = 0; neuron < HIDDEN; neuron++) {
            float value = dot(inputs[row], hidden_weights[neuron]) + hidden_bias[neuron];
            output += (value > 0 ? value : 0) * output_weights[neuron];
        }
        scores[row] = output;
    }
}
