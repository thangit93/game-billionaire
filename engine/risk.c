enum { BOARD_SIZE = 40, HORIZONS = 3, WEIGHT_SCALE = 4 * 36 * 36 * 36 };

static int rents[BOARD_SIZE];
static int rent_weights[BOARD_SIZE];
static const int roll_weights[13] = {0, 0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1};

void initialize_risk(void) {
    static int landings[HORIZONS + 1][BOARD_SIZE] = {{1}};
    // Express all probabilities and discounts with the same denominator.
    static const int discounted_roll_weights[HORIZONS] = {4 * 36 * 36, 3 * 36, 2};

    for (int horizon = 0; horizon < HORIZONS; horizon++) {
        for (int position = 0; position < BOARD_SIZE; position++) {
            for (int roll = 2; roll <= 12; roll++) {
                int destination = (position + roll) % BOARD_SIZE;
                landings[horizon + 1][destination] += landings[horizon][position] * roll_weights[roll];
            }
        }

        for (int position = 0; position < BOARD_SIZE; position++) {
            rent_weights[position] += landings[horizon + 1][position] * discounted_roll_weights[horizon];
        }
    }
}

int *rent_buffer(void) {
    return rents;
}

/* Projected rent for three rolls, discounted with distance into the future. */
double projected_risk(void) {
    int total = 0;
    for (int position = 0; position < BOARD_SIZE; position++) {
        total += rents[position] * rent_weights[position];
    }
    return (double)total / WEIGHT_SCALE;
}
